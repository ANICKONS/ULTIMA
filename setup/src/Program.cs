// Окно установки и удаления ULTIMA 2 поверх штатного установщика electron-builder (NSIS).
// Установку, обновления, запись в «Программы и компоненты» и удаление делает NSIS: окно запускает
// его без интерфейса (/S) и показывает ход работы. Интерфейс — HTML (setup/ui) в WebView2.
// Нет WebView2 — открывается обычный установщик NSIS (или обычный деинсталлятор).
//
// Один исходник — два файла (scripts/build-setup.mjs):
//   ULTIMA-Setup-<версия>.exe — с установщиком NSIS внутри (payload): установка и обновление;
//   ULTIMA-Uninstall.exe — без него, лежит в resources\uninstall: окно удаления. Его открывает
//   деинсталлятор NSIS (build/installer.nsh, customUnInit).
// Компилятор — csc из .NET Framework 4 (C# 5), есть в каждой Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace UltimaSetup
{
    internal enum Mode
    {
        Install,
        Uninstall,
    }

    internal sealed class Options
    {
        public Mode Mode;
        /// <summary>Удаление: папка установленной программы (--dir).</summary>
        public string InstallDir;
        /// <summary>Рабочая папка, которую подготовил первый запуск окна удаления (--work).</summary>
        public string WorkDir;
        /// <summary>Окно удаления уже перезапущено из временной папки.</summary>
        public bool Relaunched;

        public static Options Parse(string[] args)
        {
            var options = new Options();
            options.Mode = Payload.Exists ? Mode.Install : Mode.Uninstall;
            foreach (string arg in args)
            {
                if (arg == "--uninstall") options.Mode = Mode.Uninstall;
                else if (arg == "--relaunched") options.Relaunched = true;
                else if (arg.StartsWith("--dir=", StringComparison.Ordinal)) options.InstallDir = CleanPath(arg.Substring(6));
                else if (arg.StartsWith("--work=", StringComparison.Ordinal)) options.WorkDir = CleanPath(arg.Substring(7));
            }
            return options;
        }

        private static string CleanPath(string value)
        {
            value = value.Trim().Trim('"');
            if (value.Length == 0) return null;
            try
            {
                return Path.GetFullPath(value).TrimEnd('\\');
            }
            catch (Exception)
            {
                return null;
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            Options options = Options.Parse(args);
            Log.Start(options.Mode);
            Log.Write("args: " + string.Join(" ", args));
            try
            {
                // Окно удаления лежит в папке программы, которую удаляет NSIS: работаем из копии.
                if (options.Mode == Mode.Uninstall && !options.Relaunched) return Relaunch(options);
                bool created;
                using (var mutex = new Mutex(true, "Local\\ULTIMA-Setup-" + BuildInfo.AppGuid, out created))
                {
                    if (!created)
                    {
                        Native.ActivateOtherWindow();
                        return 0;
                    }
                    Workspace work = Workspace.Create(options.WorkDir);
                    try
                    {
                        return Run(options, work);
                    }
                    finally
                    {
                        work.Dispose();
                    }
                }
            }
            catch (Exception error)
            {
                Log.Write("fatal: " + error);
                MessageBox.Show(error.Message, "ULTIMA", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        private static int Relaunch(Options options)
        {
            string self = Assembly.GetExecutingAssembly().Location;
            string installDir = options.InstallDir;
            if (installDir == null)
            {
                // resources\uninstall\ULTIMA-Uninstall.exe → папка программы на два уровня выше.
                installDir = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(self), "..", ".."));
            }
            string work = Workspace.NewPath();
            Directory.CreateDirectory(work);
            string copy = Path.Combine(work, Path.GetFileName(self));
            File.Copy(self, copy, true);
            var info = new ProcessStartInfo(copy, CommandLine.Join("--uninstall", "--relaunched", "--work=" + work, "--dir=" + installDir));
            info.UseShellExecute = false;
            info.WorkingDirectory = Path.GetTempPath();
            Process.Start(info).Dispose();
            return 0;
        }

        // Обработчик сборок WebView2 ставится до того, как JIT встретит их типы.
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int Run(Options options, Workspace work)
        {
            AppDomain.CurrentDomain.AssemblyResolve += work.ResolveWebView;
            return RunWindow(options, work);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int RunWindow(Options options, Workspace work)
        {
            string runtime = Web.RuntimeVersion(work.WebDir);
            Log.Write("webview2 runtime: " + (runtime ?? "none"));
            if (runtime == null) return Fallback.Run(options, work);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool classic;
            using (var window = new SetupWindow(options, work))
            {
                Application.Run(window);
                classic = window.WantsClassic;
            }
            return classic ? Fallback.Run(options, work) : 0;
        }
    }

    /// <summary>Установщик NSIS, вложенный в ULTIMA-Setup.exe.</summary>
    internal static class Payload
    {
        public const string Resource = "payload/core.exe";

        public static bool Exists
        {
            get { return Assembly.GetExecutingAssembly().GetManifestResourceInfo(Resource) != null; }
        }
    }

    /// <summary>Временная папка окна: интерфейс, WebView2, профиль браузера, установщик NSIS.</summary>
    internal sealed class Workspace : IDisposable
    {
        public readonly string Root;
        public readonly string UiDir;
        public readonly string WebDir;
        public readonly string ProfileDir;

        private Workspace(string root)
        {
            Root = root;
            UiDir = Path.Combine(root, "ui");
            WebDir = Path.Combine(root, "wv2");
            ProfileDir = Path.Combine(root, "profile");
        }

        public static string BaseDir
        {
            get { return Path.Combine(Path.GetTempPath(), "ULTIMA-Setup"); }
        }

        public static string NewPath()
        {
            return Path.Combine(BaseDir, DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Process.GetCurrentProcess().Id);
        }

        public static Workspace Create(string existing)
        {
            CleanStale(existing);
            var work = new Workspace(existing ?? NewPath());
            Directory.CreateDirectory(work.Root);
            work.Unpack();
            return work;
        }

        /// <summary>Папки прошлых запусков, которые не удалились (сбой, выключение).</summary>
        private static void CleanStale(string keep)
        {
            try
            {
                if (!Directory.Exists(BaseDir)) return;
                foreach (string dir in Directory.GetDirectories(BaseDir))
                {
                    if (keep != null && string.Equals(dir, keep, StringComparison.OrdinalIgnoreCase)) continue;
                    if (Directory.GetLastWriteTime(dir) > DateTime.Now.AddDays(-1)) continue;
                    Fs.TryDelete(dir, null);
                }
            }
            catch (Exception error)
            {
                Log.Write("clean stale: " + error.Message);
            }
        }

        private void Unpack()
        {
            Assembly assembly = Assembly.GetExecutingAssembly();
            foreach (string name in assembly.GetManifestResourceNames())
            {
                string target;
                if (name.StartsWith("ui/", StringComparison.Ordinal)) target = Path.Combine(UiDir, name.Substring(3).Replace('/', '\\'));
                else if (name.StartsWith("wv2/", StringComparison.Ordinal)) target = Path.Combine(WebDir, name.Substring(4));
                else continue;
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                using (Stream source = assembly.GetManifestResourceStream(name))
                using (FileStream file = File.Create(target))
                {
                    source.CopyTo(file);
                }
            }
        }

        /// <summary>Установщик NSIS на диск: его запускает установка и обычный режим.</summary>
        public string ExtractPayload()
        {
            string target = Path.Combine(Root, BuildInfo.PayloadName);
            if (File.Exists(target)) return target;
            string partial = target + ".part";
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(Payload.Resource))
            {
                if (source == null) throw new InvalidOperationException("The installer has no NSIS package inside");
                using (FileStream file = File.Create(partial))
                {
                    source.CopyTo(file, 1 << 20);
                }
            }
            File.Move(partial, target);
            return target;
        }

        public Assembly ResolveWebView(object sender, ResolveEventArgs args)
        {
            string name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
            string path = Path.Combine(WebDir, name + ".dll");
            return File.Exists(path) ? Assembly.LoadFrom(path) : null;
        }

        /// <summary>
        /// Браузер WebView2 выходит не сразу, а окно удаления запущено из этой же папки: папку
        /// удаляет cmd через несколько секунд после выхода.
        /// </summary>
        public void Dispose()
        {
            Native.ScheduleDelete(Root);
        }
    }

    internal static class CommandLine
    {
        /// <summary>Аргумент по правилам CommandLineToArgvW.</summary>
        public static string Quote(string value)
        {
            if (value.Length > 0 && value.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return value;
            var builder = new StringBuilder("\"");
            int slashes = 0;
            foreach (char c in value)
            {
                if (c == '\\')
                {
                    slashes++;
                    continue;
                }
                if (c == '"')
                {
                    builder.Append('\\', slashes * 2 + 1);
                    builder.Append('"');
                }
                else
                {
                    builder.Append('\\', slashes);
                    builder.Append(c);
                }
                slashes = 0;
            }
            builder.Append('\\', slashes * 2);
            builder.Append('"');
            return builder.ToString();
        }

        public static string Join(params string[] args)
        {
            return string.Join(" ", Array.ConvertAll(args, Quote));
        }
    }

    /// <summary>Журнал последнего запуска: %TEMP%\ULTIMA-Setup\setup.log (uninstall.log).</summary>
    internal static class Log
    {
        private static readonly object Gate = new object();
        private static string file;

        public static string FilePath
        {
            get { return file; }
        }

        public static void Start(Mode mode)
        {
            try
            {
                Directory.CreateDirectory(Workspace.BaseDir);
                file = Path.Combine(Workspace.BaseDir, mode == Mode.Install ? "setup.log" : "uninstall.log");
                File.WriteAllText(file, "ULTIMA " + BuildInfo.Version + " " + mode + ", " + DateTime.Now.ToString("u") + Environment.NewLine);
            }
            catch (Exception)
            {
                file = null;
            }
        }

        public static void Write(string line)
        {
            if (file == null) return;
            lock (Gate)
            {
                try
                {
                    File.AppendAllText(file, DateTime.Now.ToString("HH:mm:ss.fff") + " " + line + Environment.NewLine);
                }
                catch (Exception)
                {
                    // Журнал не должен ломать установку.
                }
            }
        }
    }

    internal static class Fallback
    {
        /// <summary>Нет WebView2 или окно не открылось: обычный установщик или деинсталлятор NSIS.</summary>
        public static int Run(Options options, Workspace work)
        {
            try
            {
                if (options.Mode == Mode.Install)
                {
                    string core = work.ExtractPayload();
                    Log.Write("classic installer: " + core);
                    var info = new ProcessStartInfo(core);
                    info.UseShellExecute = true;
                    info.WorkingDirectory = work.Root;
                    using (Process process = Process.Start(info))
                    {
                        // Файл установщика лежит во временной папке: ждём, пока он не закончит.
                        if (process != null) process.WaitForExit();
                    }
                    return 0;
                }
                string dir = options.InstallDir;
                if (dir == null)
                {
                    Installation found = Installation.Find();
                    if (found != null) dir = found.Dir;
                }
                if (dir == null) return 1;
                string uninstaller = Path.Combine(dir, Installation.UninstallerName);
                Log.Write("classic uninstaller: " + uninstaller);
                var start = new ProcessStartInfo(uninstaller, "--classic " + (BuildInfo.PerMachine ? "/allusers" : "/currentuser"));
                start.UseShellExecute = true;
                using (Process.Start(start))
                {
                    return 0;
                }
            }
            catch (System.ComponentModel.Win32Exception error)
            {
                // 1223 — человек отказал в правах администратора.
                Log.Write("classic: " + error.NativeErrorCode + " " + error.Message);
                return error.NativeErrorCode == 1223 ? 0 : 1;
            }
        }
    }

    internal static class Json
    {
        public static string Str(IDictionary<string, object> message, string key)
        {
            object value;
            return message.TryGetValue(key, out value) && value is string ? (string)value : null;
        }

        public static bool Bool(IDictionary<string, object> message, string key)
        {
            object value;
            return message.TryGetValue(key, out value) && value is bool && (bool)value;
        }

        public static Dictionary<string, object> Message(string type)
        {
            var message = new Dictionary<string, object>();
            message["type"] = type;
            return message;
        }
    }
}
