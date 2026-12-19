// Установка и удаление: запуск NSIS без интерфейса и ход работы по файлам на диске.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Threading;

namespace UltimaSetup
{
    internal abstract class Flow
    {
        private const int Cancelled = 1223;

        /// <summary>{type: "progress", value: 0…1, stage}.</summary>
        public event Action<Dictionary<string, object>> Progress;
        /// <summary>{type: "finished", ok, …}.</summary>
        public event Action<Dictionary<string, object>> Finished;

        public void Start()
        {
            var thread = new Thread(Guarded);
            thread.IsBackground = true;
            thread.Start();
        }

        protected abstract void Run();

        private void Guarded()
        {
            try
            {
                Run();
            }
            catch (Exception error)
            {
                Log.Write("flow failed: " + error);
                Fail("exception", 0, error.Message);
            }
        }

        protected void Report(double value, string stage)
        {
            Dictionary<string, object> message = Json.Message("progress");
            message["value"] = Math.Max(0, Math.Min(1, value));
            message["stage"] = stage;
            Action<Dictionary<string, object>> handler = Progress;
            if (handler != null) handler(message);
        }

        protected void Succeed(List<string> warnings)
        {
            Dictionary<string, object> message = Json.Message("finished");
            message["ok"] = true;
            message["warnings"] = warnings == null ? new string[0] : warnings.ToArray();
            Log.Write("finished: ok" + (warnings != null && warnings.Count > 0 ? ", not removed: " + string.Join("; ", warnings) : ""));
            Raise(message);
        }

        /// <summary>reason: uac, exit, verify, missing, exception.</summary>
        protected void Fail(string reason, int code, string detail)
        {
            Dictionary<string, object> message = Json.Message("finished");
            message["ok"] = false;
            message["reason"] = reason;
            message["code"] = code;
            message["detail"] = detail;
            Log.Write("finished: " + reason + " " + code + " " + detail);
            Raise(message);
        }

        private void Raise(Dictionary<string, object> message)
        {
            Action<Dictionary<string, object>> handler = Finished;
            if (handler != null) handler(message);
        }

        /// <summary>Запуск NSIS; null — человек отказал в правах администратора (UAC).</summary>
        protected static Process StartNsis(string file, string args, string cwd)
        {
            Log.Write("run: " + file + " " + args);
            try
            {
                return Elevation.Start(file, args, cwd, BuildInfo.PerMachine);
            }
            catch (Win32Exception error)
            {
                if (error.NativeErrorCode == Cancelled) return null;
                throw;
            }
        }
    }

    internal sealed class InstallFlow : Flow
    {
        private readonly Workspace work;
        private readonly string dir;
        private readonly bool desktop;
        private readonly bool startMenu;
        private readonly string language;
        private readonly bool update;

        public InstallFlow(Workspace work, string dir, bool desktop, bool startMenu, string language, bool update)
        {
            this.work = work;
            this.dir = dir;
            this.desktop = desktop;
            this.startMenu = startMenu;
            this.language = language;
            this.update = update;
        }

        protected override void Run()
        {
            Report(0, "prepare");
            string core = work.ExtractPayload();
            var monitor = new InstallMonitor(dir, update);
            // /D= — последним и без кавычек: так его читает NSIS.
            string args = BuildInfo.PerMachine ? "/S" : "/S /currentuser";
            if (!desktop) args += " --no-desktop-shortcut";
            if (!startMenu) args += " --no-start-menu-shortcut";
            args += " /D=" + dir;
            Process process = StartNsis(core, args, work.Root);
            if (process == null)
            {
                Fail("uac", 0, null);
                return;
            }
            int code;
            using (process)
            {
                while (!process.WaitForExit(200))
                {
                    InstallMonitor.Step step = monitor.Tick();
                    Report(step.Value, step.Stage);
                }
                code = process.ExitCode;
            }
            Report(0.99, "finish");
            Installation now = Installation.Find();
            bool installed = File.Exists(Path.Combine(dir, BuildInfo.ExeName));
            Log.Write("nsis exit " + code + ", exe " + installed + ", registry " + (now == null ? "none" : now.Version + " " + now.Dir));
            if (code != 0)
            {
                Fail("exit", code, null);
                return;
            }
            if (!installed || now == null || now.Version != BuildInfo.Version || !Folder.Same(now.Dir, dir))
            {
                Fail("verify", code, null);
                return;
            }
            Hints.WriteLanguage(language);
            Report(1, "finish");
            Succeed(null);
        }
    }

    /// <summary>
    /// Ход тихой установки NSIS по диску. Порядок NSIS: удаление прошлой версии → пакет программы
    /// (app-64.7z) в свою временную папку nsXXXX.tmp → распаковка в 7z-out рядом → копирование в
    /// папку программы → ярлыки и реестр. Своя временная папка NSIS видна, если UAC поднял права
    /// той же учётной записи (обычный случай); иначе ход — по папке программы.
    /// </summary>
    internal sealed class InstallMonitor
    {
        public struct Step
        {
            public double Value;
            public string Stage;
        }

        private readonly string dir;
        private readonly bool update;
        private readonly string temp = Path.GetTempPath();
        private readonly HashSet<string> before;
        private readonly DateTime started = DateTime.UtcNow;
        private string plugins;
        private long dirFloor = long.MaxValue;
        private double shown;

        public InstallMonitor(string dir, bool update)
        {
            this.dir = dir;
            this.update = update;
            before = new HashSet<string>(NsisDirs(), StringComparer.OrdinalIgnoreCase);
        }

        private IEnumerable<string> NsisDirs()
        {
            try
            {
                return Directory.GetDirectories(temp, "ns*.tmp");
            }
            catch (Exception)
            {
                return new string[0];
            }
        }

        public Step Tick()
        {
            double seconds = (DateTime.UtcNow - started).TotalSeconds;
            if (plugins == null) plugins = FindPlugins();
            long total = Math.Max(1, BuildInfo.UnpackedBytes);
            long package = Math.Max(1, BuildInfo.PackageBytes);
            double target;
            string stage;
            if (plugins != null)
            {
                long unpacked = Fs.DirSize(Path.Combine(plugins, "7z-out"));
                long written = Fs.FileSize(Path.Combine(plugins, "app-64.7z"));
                if (unpacked >= total * 0.98)
                {
                    target = 0.55 + 0.42 * Ratio(Fs.DirSize(dir), total);
                    stage = "copy";
                }
                else if (unpacked > 0)
                {
                    target = 0.15 + 0.40 * Ratio(unpacked, total);
                    stage = "unpack";
                }
                else if (written > 0)
                {
                    target = 0.05 + 0.10 * Ratio(written, package);
                    stage = "unpack";
                }
                else
                {
                    target = Creep(seconds, 0.05, 6);
                    stage = update ? "remove" : "prepare";
                }
            }
            else
            {
                // Своей папки NSIS не видно: до копирования — плавно, потом — по папке программы.
                long size = Fs.DirSize(dir);
                dirFloor = Math.Min(dirFloor, size);
                long grown = size - dirFloor;
                if (grown > (8L << 20))
                {
                    target = 0.5 + 0.47 * Ratio(grown, total);
                    stage = "copy";
                }
                else
                {
                    target = Creep(seconds, 0.5, 25);
                    stage = seconds < 4 && update ? "remove" : "unpack";
                }
            }
            shown = Math.Max(shown, shown + (target - shown) * 0.35);
            var step = new Step();
            step.Value = Math.Min(0.98, shown);
            step.Stage = stage;
            return step;
        }

        private string FindPlugins()
        {
            foreach (string candidate in NsisDirs())
            {
                if (before.Contains(candidate)) continue;
                if (File.Exists(Path.Combine(candidate, "app-64.7z")) || Directory.Exists(Path.Combine(candidate, "7z-out")))
                {
                    Log.Write("nsis temp: " + candidate);
                    return candidate;
                }
            }
            return null;
        }

        private static double Ratio(long part, long whole)
        {
            return Math.Max(0, Math.Min(1, (double)part / whole));
        }

        /// <summary>Плавно к limit: за tau секунд — примерно две трети пути.</summary>
        private static double Creep(double seconds, double limit, double tau)
        {
            return limit * (1 - Math.Exp(-seconds / tau));
        }
    }

    internal sealed class UninstallFlow : Flow
    {
        private readonly Workspace work;
        private readonly string dir;
        private readonly bool data;
        private readonly bool ollama;

        public UninstallFlow(Workspace work, string dir, bool data, bool ollama)
        {
            this.work = work;
            this.dir = dir;
            this.data = data;
            this.ollama = ollama;
        }

        protected override void Run()
        {
            var failures = new List<string>();
            Report(0.02, "app");
            string uninstaller = Path.Combine(dir, Installation.UninstallerName);
            if (!File.Exists(uninstaller))
            {
                Fail("missing", 0, uninstaller);
                return;
            }
            // Как делает сам NSIS при обновлении: копия деинсталлятора вне папки и _?= — тогда
            // он работает на месте, окно дожидается конца и вся папка удаляется.
            string copy = Path.Combine(work.Root, "uninstall-core.exe");
            File.Copy(uninstaller, copy, true);
            long start = Math.Max(1, Fs.DirSize(dir));
            string args = "/S " + (BuildInfo.PerMachine ? "/allusers" : "/currentuser") + " _?=" + dir;
            Process process = StartNsis(copy, args, work.Root);
            if (process == null)
            {
                Fail("uac", 0, null);
                return;
            }
            int code;
            using (process)
            {
                double shown = 0.02;
                while (!process.WaitForExit(200))
                {
                    double gone = 1 - (double)Fs.DirSize(dir) / start;
                    shown = Math.Max(shown, 0.02 + 0.7 * Math.Max(0, Math.Min(1, gone)));
                    Report(shown, "app");
                }
                code = process.ExitCode;
            }
            bool removed = !File.Exists(Path.Combine(dir, BuildInfo.ExeName));
            Log.Write("nsis exit " + code + ", removed " + removed);
            if (code != 0 || !removed)
            {
                Fail(code != 0 ? "exit" : "verify", code, null);
                return;
            }
            if (Directory.Exists(dir)) Fs.TryDelete(dir, null);
            Report(0.75, "cache");
            Fs.TryDelete(Paths.UpdaterCache, failures);
            if (ollama)
            {
                Report(0.8, "ollama");
                RemoveOwnOllama(failures);
            }
            if (data)
            {
                Report(0.9, "data");
                RemoveData(failures);
            }
            Report(1, "done");
            Succeed(failures);
        }

        /// <summary>
        /// Своя Ollama ULTIMA, как в настройках программы: из архива — просто папка; из установщика
        /// Ollama (1.x, ранние 2.0) — сначала его штатный деинсталлятор.
        /// </summary>
        private void RemoveOwnOllama(List<string> failures)
        {
            string root = Paths.OwnOllama;
            string exe = Path.Combine(root, "ollama.exe");
            if (!File.Exists(exe)) return;
            StopProcessesIn(root);
            string unins = Path.Combine(root, "unins000.exe");
            if (File.Exists(unins))
            {
                try
                {
                    var info = new ProcessStartInfo(unins, "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART");
                    info.UseShellExecute = false;
                    using (Process process = Process.Start(info))
                    {
                        process.WaitForExit(5 * 60 * 1000);
                    }
                    // Деинсталлятор доделывает работу из своей копии: ждём, пока исчезнет ollama.exe.
                    DateTime until = DateTime.UtcNow.AddSeconds(60);
                    while (File.Exists(exe) && DateTime.UtcNow < until) Thread.Sleep(500);
                }
                catch (Exception error)
                {
                    Log.Write("ollama uninstall: " + error.Message);
                }
            }
            Fs.TryDelete(root, null);
            if (File.Exists(exe)) failures.Add(root);
        }

        private static void StopProcessesIn(string root)
        {
            string prefix = root.TrimEnd('\\') + "\\";
            foreach (Process process in Process.GetProcesses())
            {
                using (process)
                {
                    string name = process.ProcessName.ToLowerInvariant();
                    if (name != "ollama" && name != "ollama app" && name != "llama-server") continue;
                    try
                    {
                        if (!process.MainModule.FileName.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                        Log.Write("stop " + process.ProcessName + " " + process.Id);
                        process.Kill();
                        process.WaitForExit(5000);
                    }
                    catch (Exception)
                    {
                        // Чужой процесс или уже вышел.
                    }
                }
            }
        }

        /// <summary>Данные программы. Ollama внутри остаётся, если её не просили удалить.</summary>
        private void RemoveData(List<string> failures)
        {
            string root = Paths.Data;
            bool keepOllama = Directory.Exists(Paths.OwnOllama);
            if (Directory.Exists(root))
            {
                foreach (string entry in Directory.GetFileSystemEntries(root))
                {
                    if (keepOllama && Folder.Same(entry, Paths.OwnOllama)) continue;
                    Fs.TryDelete(entry, failures);
                }
                if (!keepOllama) Fs.TryDelete(root, failures);
            }
            if (Directory.Exists(Paths.PackageData)) Fs.TryDelete(Paths.PackageData, failures);
        }
    }
}
