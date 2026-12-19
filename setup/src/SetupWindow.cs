// Окно: рамка без заголовка Windows, внутри — страница setup/ui в WebView2. Страница и окно
// обмениваются сообщениями JSON (chrome.webview.postMessage): список — в setup/ui/setup.js.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace UltimaSetup
{
    internal static class Web
    {
        /// <summary>Версия среды WebView2 или null, если её нет.</summary>
        public static string RuntimeVersion(string loaderDir)
        {
            try
            {
                CoreWebView2Environment.SetLoaderDllFolderPath(loaderDir);
                return CoreWebView2Environment.GetAvailableBrowserVersionString();
            }
            catch (Exception error)
            {
                Log.Write("webview2 check: " + error.Message);
                return null;
            }
        }
    }

    internal static class Texts
    {
        public static readonly string[] AllTitles = { "Установка ULTIMA", "ULTIMA Setup", "Удаление ULTIMA", "Uninstall ULTIMA" };

        /// <summary>Язык окна по языку Windows: русский для русского и соседних, иначе английский.</summary>
        public static string SystemLanguage()
        {
            string code = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return code == "ru" || code == "uk" || code == "be" || code == "kk" ? "ru" : "en";
        }

        public static string Title(Mode mode, string language)
        {
            int index = (mode == Mode.Install ? 0 : 2) + (language == "en" ? 1 : 0);
            return AllTitles[index];
        }

        public static string PickTitle(string language)
        {
            return language == "en" ? "Where to install ULTIMA" : "Куда установить ULTIMA";
        }

        public static string PickButton(string language)
        {
            return language == "en" ? "Select folder" : "Выбрать папку";
        }
    }

    internal sealed class SetupWindow : Form
    {
        private const string Host = "ultima-setup.example";
        private const string Origin = "https://" + Host + "/";
        private const int LogicalWidth = 1040;
        private const int LogicalHeight = 680;
        /// <summary>Сколько рабочей области экрана окно может занять, прежде чем уменьшиться.</summary>
        private const double MaxScreenShare = 0.92;
        private const int RegionRadius = 12;

        private readonly Options options;
        private readonly Workspace work;
        private readonly WebView2 view;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private readonly System.Windows.Forms.Timer watch = new System.Windows.Forms.Timer();
        private string language;
        // Известно до создания окна: первый SizeChanged приходит ещё с размером по умолчанию.
        private readonly string frame = Native.FrameKind;
        private int dpi = 96;
        private bool busy;
        private bool lastRunning;
        /// <summary>Куда установлена программа после успешной установки (для «Запустить»).</summary>
        private string installedDir;

        public SetupWindow(Options options, Workspace work)
        {
            this.options = options;
            this.work = work;
            language = Texts.SystemLanguage();
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = Native.Background;
            Text = Texts.Title(options.Mode, language);
            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch (Exception)
            {
                // Без значка в панели задач — не страшно.
            }
            view = new WebView2();
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = Native.Background;
            Controls.Add(view);
            watch.Interval = 1500;
            watch.Tick += delegate { PostRunning(false); };
        }

        /// <summary>Окно не открылось или человек выбрал обычный установщик.</summary>
        public bool WantsClassic { get; private set; }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams p = base.CreateParams;
                p.ClassStyle |= 0x00020000; // CS_DROPSHADOW
                p.Style |= 0x00020000 | 0x00080000; // WS_MINIMIZEBOX | WS_SYSMENU: свернуть и закрыть из панели задач
                return p;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.StyleFrame(Handle);
            Screen screen = Screen.FromPoint(Cursor.Position);
            dpi = Native.DpiFor(screen);
            Rectangle area = screen.WorkingArea;
            // Маленький экран (1366×768, крупный масштаб): окно и страница уменьшаются вместе,
            // вёрстка остаётся та же.
            double fit = Math.Min(
                1.0,
                Math.Min(area.Width * MaxScreenShare / (LogicalWidth * dpi / 96.0), area.Height * MaxScreenShare / (LogicalHeight * dpi / 96.0)));
            view.ZoomFactor = fit;
            int width = (int)Math.Round(LogicalWidth * dpi / 96.0 * fit);
            int height = (int)Math.Round(LogicalHeight * dpi / 96.0 * fit);
            Bounds = new Rectangle(area.Left + (area.Width - width) / 2, area.Top + (area.Height - height) / 2, width, height);
        }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            if (frame == "region" && IsHandleCreated) Native.RoundRegion(this, RegionRadius * dpi / 96);
        }

        /// <summary>
        /// Окно, открытое из фоновой цепочки (деинсталлятор → окно удаления), Windows может
        /// оставить под другими окнами: поднимаем его наверх, не делая «поверх всех».
        /// </summary>
        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            TopMost = true;
            TopMost = false;
            Activate();
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_DPICHANGED)
            {
                dpi = (int)((long)m.WParam & 0xFFFF);
                Native.ApplySuggestedBounds(Handle, m.LParam);
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try
            {
                var settings = new CoreWebView2EnvironmentOptions();
                settings.Language = language;
                CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, work.ProfileDir, settings);
                await view.EnsureCoreWebView2Async(environment);
                CoreWebView2 core = view.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsWebMessageEnabled = true;
                TryDisableGestures(core.Settings);
                core.SetVirtualHostNameToFolderMapping(Host, work.UiDir, CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting += OnNavigationStarting;
                core.NewWindowRequested += OnNewWindowRequested;
                core.WebMessageReceived += OnWebMessage;
                core.ProcessFailed += OnProcessFailed;
                core.Navigate(Origin + "index.html");
            }
            catch (Exception error)
            {
                Log.Write("webview2 start: " + error);
                WantsClassic = true;
                Close();
            }
        }

        private static void TryDisableGestures(CoreWebView2Settings settings)
        {
            // Свойства новых версий WebView2: в старой среде их нет.
            try
            {
                settings.IsPinchZoomEnabled = false;
                settings.IsSwipeNavigationEnabled = false;
                settings.IsGeneralAutofillEnabled = false;
                settings.IsPasswordAutosaveEnabled = false;
            }
            catch (Exception)
            {
                // Не важно для окна установки.
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Установщик NSIS нельзя прервать посередине: окно ждёт его.
            if (busy && e.CloseReason != CloseReason.WindowsShutDown && e.CloseReason != CloseReason.TaskManagerClosing)
            {
                e.Cancel = true;
                return;
            }
            watch.Stop();
            base.OnFormClosing(e);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                watch.Dispose();
                view.Dispose();
            }
            base.Dispose(disposing);
        }

        private void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (!e.Uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) e.Cancel = true;
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
        }

        private void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            Log.Write("webview2 process failed: " + e.ProcessFailedKind);
            if (!busy && e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                WantsClassic = true;
                Close();
            }
            else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
            {
                view.CoreWebView2.Reload();
            }
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) return;
            Dictionary<string, object> message;
            try
            {
                message = json.DeserializeObject(e.WebMessageAsJson) as Dictionary<string, object>;
            }
            catch (Exception)
            {
                return;
            }
            if (message == null) return;
            // Диалоги и перетаскивание крутят свой цикл сообщений: не внутри обработчика WebView2.
            BeginInvoke(new Action(delegate { Dispatch(message); }));
        }

        private void Dispatch(Dictionary<string, object> message)
        {
            string type = Json.Str(message, "type");
            switch (type)
            {
                case "ready":
                    Post(options.Mode == Mode.Install ? InstallInit() : UninstallInit());
                    watch.Start();
                    break;
                case "drag":
                    if (WindowState == FormWindowState.Normal) Native.BeginDrag(Handle);
                    break;
                case "minimize":
                    WindowState = FormWindowState.Minimized;
                    break;
                case "close":
                    if (!busy) Close();
                    break;
                case "language":
                    language = Json.Str(message, "value") == "en" ? "en" : "ru";
                    Text = Texts.Title(options.Mode, language);
                    break;
                case "browse":
                    Browse(Json.Str(message, "dir"));
                    break;
                case "install":
                    StartInstall(message);
                    break;
                case "uninstall":
                    StartUninstall(message);
                    break;
                case "launch":
                    Launch();
                    break;
                case "classic":
                    if (busy) return;
                    WantsClassic = true;
                    Close();
                    break;
                case "log":
                    OpenLog();
                    break;
            }
        }

        private void Post(Dictionary<string, object> message)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                BeginInvoke(new Action<Dictionary<string, object>>(Post), message);
                return;
            }
            if (view.CoreWebView2 != null) view.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
        }

        private Dictionary<string, object> Base(string mode)
        {
            Dictionary<string, object> message = Json.Message("init");
            message["mode"] = mode;
            message["version"] = BuildInfo.Version;
            message["language"] = language;
            message["frame"] = frame;
            message["running"] = lastRunning = Installation.AppRunning();
            message["log"] = Log.FilePath;
            return message;
        }

        private Dictionary<string, object> InstallInit()
        {
            Installation existing = Installation.Find();
            string dir = existing != null ? existing.Dir : Folder.Default();
            Dictionary<string, object> message = Base("install");
            FolderCheck check = Folder.Check(dir, existing);
            message["dir"] = check.Dir;
            message["need"] = check.Need;
            message["free"] = check.Free;
            message["problem"] = check.Problem;
            if (existing != null)
            {
                var info = new Dictionary<string, object>();
                info["version"] = existing.Version;
                info["legacy"] = existing.Legacy;
                message["existing"] = info;
            }
            else
            {
                message["existing"] = null;
            }
            Log.Write("install init: dir=" + check.Dir + " problem=" + check.Problem + " existing=" + (existing == null ? "none" : existing.Version));
            return message;
        }

        private Dictionary<string, object> UninstallInit()
        {
            string dir = options.InstallDir;
            Installation existing = Installation.Find();
            if (dir == null && existing != null) dir = existing.Dir;
            Dictionary<string, object> message = Base("uninstall");
            if (existing != null && existing.Version != null) message["version"] = existing.Version;
            message["dir"] = dir;
            message["found"] = dir != null && File.Exists(Path.Combine(dir, Installation.UninstallerName));
            message["dataDir"] = Paths.Data;
            message["hasData"] = Directory.Exists(Paths.Data);
            message["ownOllama"] = File.Exists(Path.Combine(Paths.OwnOllama, "ollama.exe"));
            // Размеры папок считаются в фоне: в данных могут быть гигабайты.
            var thread = new Thread(PostSizes);
            thread.IsBackground = true;
            thread.Start();
            return message;
        }

        private void PostSizes()
        {
            long ollama = Fs.DirSize(Paths.OwnOllama);
            long data = Fs.DirSize(Paths.Data) - ollama;
            Dictionary<string, object> message = Json.Message("sizes");
            message["data"] = data;
            message["ollama"] = ollama;
            Post(message);
        }

        private void PostRunning(bool force)
        {
            if (busy) return;
            bool running = Installation.AppRunning();
            if (!force && running == lastRunning) return;
            lastRunning = running;
            Dictionary<string, object> message = Json.Message("running");
            message["value"] = running;
            Post(message);
        }

        private void Browse(string current)
        {
            if (busy || options.Mode != Mode.Install) return;
            string picked = FolderPicker.Pick(Handle, Texts.PickTitle(language), Texts.PickButton(language), Folder.ExistingAncestor(current));
            if (picked == null) return;
            string dir = Folder.Normalize(picked);
            Post(Folder.Check(dir, Installation.Find()).ToMessage("folder"));
        }

        private void StartInstall(Dictionary<string, object> message)
        {
            if (busy || options.Mode != Mode.Install) return;
            // Обновление ставится в ту же папку; новая установка — в выбранную и проверенную здесь.
            Installation existing = Installation.Find();
            string dir = existing != null ? existing.Dir : Folder.Normalize(Json.Str(message, "dir"));
            FolderCheck check = Folder.Check(dir, existing);
            if (check.Problem != null)
            {
                Post(check.ToMessage("folder"));
                return;
            }
            busy = true;
            watch.Stop();
            var flow = new InstallFlow(work, check.Dir, Json.Bool(message, "desktop"), Json.Bool(message, "startMenu"), language, existing != null);
            flow.Progress += Post;
            flow.Finished += delegate(Dictionary<string, object> result)
            {
                BeginInvoke(new Action(delegate
                {
                    busy = false;
                    if (Json.Bool(result, "ok")) installedDir = check.Dir;
                    Post(result);
                }));
            };
            flow.Start();
        }

        private void StartUninstall(Dictionary<string, object> message)
        {
            if (busy || options.Mode != Mode.Uninstall) return;
            string dir = options.InstallDir;
            if (dir == null)
            {
                Installation existing = Installation.Find();
                if (existing != null) dir = existing.Dir;
            }
            if (dir == null) return;
            busy = true;
            watch.Stop();
            var flow = new UninstallFlow(work, dir, Json.Bool(message, "data"), Json.Bool(message, "ollama"));
            flow.Progress += Post;
            flow.Finished += delegate(Dictionary<string, object> result)
            {
                BeginInvoke(new Action(delegate
                {
                    busy = false;
                    Post(result);
                }));
            };
            flow.Start();
        }

        private void Launch()
        {
            if (installedDir == null) return;
            try
            {
                Native.StartAsUser(Path.Combine(installedDir, BuildInfo.ExeName));
            }
            catch (Exception error)
            {
                Log.Write("launch: " + error.Message);
            }
            Close();
        }

        private void OpenLog()
        {
            if (Log.FilePath == null || !File.Exists(Log.FilePath)) return;
            try
            {
                using (System.Diagnostics.Process.Start("notepad.exe", CommandLine.Quote(Log.FilePath)))
                {
                    // Только открыть.
                }
            }
            catch (Exception error)
            {
                Log.Write("open log: " + error.Message);
            }
        }
    }
}
