// Установленная ULTIMA, выбор папки, размеры и удаление файлов.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace UltimaSetup
{
    /// <summary>Что уже стоит: запись NSIS в реестре (HKLM для всех пользователей, HKCU — для себя).</summary>
    internal sealed class Installation
    {
        public const string UninstallerName = "Uninstall " + BuildInfo.ProductFilename + ".exe";

        public string Dir;
        public string Version;
        /// <summary>ULTIMA 1.x: её деинсталлятор не запускается (build/installer.nsh).</summary>
        public bool Legacy;

        public static Installation Find()
        {
            RegistryHive[] hives = BuildInfo.PerMachine
                ? new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser }
                : new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine };
            foreach (RegistryHive hive in hives)
            {
                try
                {
                    using (RegistryKey root = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
                    using (RegistryKey uninstall = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + BuildInfo.AppGuid))
                    using (RegistryKey install = root.OpenSubKey(@"Software\" + BuildInfo.AppGuid))
                    {
                        string dir = Read(install, "InstallLocation") ?? Read(uninstall, "InstallLocation");
                        if (dir == null || !File.Exists(Path.Combine(dir, BuildInfo.ExeName))) continue;
                        var found = new Installation();
                        found.Dir = dir.TrimEnd('\\');
                        found.Version = Read(uninstall, "DisplayVersion");
                        found.Legacy = found.Version != null && found.Version.StartsWith("1.", StringComparison.Ordinal);
                        return found;
                    }
                }
                catch (Exception error)
                {
                    Log.Write("registry " + hive + ": " + error.Message);
                }
            }
            return null;
        }

        private static string Read(RegistryKey key, string name)
        {
            if (key == null) return null;
            string value = key.GetValue(name) as string;
            return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        }

        public static bool AppRunning()
        {
            Process[] processes = Process.GetProcessesByName(Path.GetFileNameWithoutExtension(BuildInfo.ExeName));
            foreach (Process process in processes) process.Dispose();
            return processes.Length > 0;
        }
    }

    internal sealed class FolderCheck
    {
        public string Dir;
        /// <summary>Сколько займёт программа.</summary>
        public long Need;
        public long Free = -1;
        /// <summary>null, invalid, system, not-empty, space, space-temp.</summary>
        public string Problem;

        public Dictionary<string, object> ToMessage(string type)
        {
            Dictionary<string, object> message = Json.Message(type);
            message["dir"] = Dir;
            message["need"] = Need;
            message["free"] = Free;
            message["problem"] = Problem;
            return message;
        }
    }

    internal static class Folder
    {
        private const long Margin = 64L << 20;

        public static string Default()
        {
            string root = BuildInfo.PerMachine
                ? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
            return Path.Combine(root, BuildInfo.InstallDirName);
        }

        /// <summary>Выбранная папка → папка программы: «D:\Games» → «D:\Games\ULTIMA», как в NSIS.</summary>
        public static string Normalize(string picked)
        {
            if (string.IsNullOrWhiteSpace(picked)) return null;
            try
            {
                string full = Path.GetFullPath(picked.Trim());
                if (full.Length > 3) full = full.TrimEnd('\\');
                if (!string.Equals(Path.GetFileName(full), BuildInfo.InstallDirName, StringComparison.OrdinalIgnoreCase))
                {
                    full = Path.Combine(full, BuildInfo.InstallDirName);
                }
                return full;
            }
            catch (Exception)
            {
                return null;
            }
        }

        public static FolderCheck Check(string dir, Installation existing)
        {
            var check = new FolderCheck();
            check.Dir = dir;
            check.Need = BuildInfo.UnpackedBytes;
            if (dir == null || dir.StartsWith(@"\\", StringComparison.Ordinal) || !Path.IsPathRooted(dir))
            {
                check.Problem = "invalid";
                return check;
            }
            string root = Path.GetPathRoot(dir);
            if (dir.TrimEnd('\\').Length <= root.TrimEnd('\\').Length)
            {
                check.Problem = "invalid";
                return check;
            }
            if (IsInside(dir, Environment.GetFolderPath(Environment.SpecialFolder.Windows)))
            {
                check.Problem = "system";
                return check;
            }
            try
            {
                var drive = new DriveInfo(root);
                if (!drive.IsReady || drive.DriveType == DriveType.CDRom || drive.DriveType == DriveType.Network)
                {
                    check.Problem = "invalid";
                    return check;
                }
                check.Free = drive.AvailableFreeSpace;
            }
            catch (Exception)
            {
                check.Problem = "invalid";
                return check;
            }
            bool update = existing != null && Same(existing.Dir, dir);
            if (!update && Directory.Exists(dir) && !File.Exists(Path.Combine(dir, BuildInfo.ExeName)))
            {
                try
                {
                    if (Directory.EnumerateFileSystemEntries(dir).Any()) check.Problem = "not-empty";
                }
                catch (Exception)
                {
                    check.Problem = "invalid";
                }
                if (check.Problem != null) return check;
            }
            // Установщик распаковывает программу во временную папку, а потом копирует на место.
            long need = update ? Math.Max(0, BuildInfo.UnpackedBytes - Fs.DirSize(dir)) : BuildInfo.UnpackedBytes;
            long temp = BuildInfo.PackageBytes * 2 + BuildInfo.UnpackedBytes;
            string tempRoot = Path.GetPathRoot(Path.GetTempPath());
            if (string.Equals(tempRoot, root, StringComparison.OrdinalIgnoreCase))
            {
                if (check.Free < need + temp + Margin) check.Problem = "space";
                return check;
            }
            if (check.Free < need + Margin)
            {
                check.Problem = "space";
                return check;
            }
            try
            {
                if (new DriveInfo(tempRoot).AvailableFreeSpace < temp + Margin) check.Problem = "space-temp";
            }
            catch (Exception)
            {
                // Временная папка недоступна — скажет сам установщик.
            }
            return check;
        }

        /// <summary>Ближайшая существующая папка: с неё начинается выбор.</summary>
        public static string ExistingAncestor(string dir)
        {
            try
            {
                string current = dir;
                while (!string.IsNullOrEmpty(current) && !Directory.Exists(current)) current = Path.GetDirectoryName(current);
                return current;
            }
            catch (Exception)
            {
                return null;
            }
        }

        public static bool Same(string a, string b)
        {
            if (a == null || b == null) return false;
            return string.Equals(a.TrimEnd('\\'), b.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }

        private static bool IsInside(string path, string parent)
        {
            if (string.IsNullOrEmpty(parent)) return false;
            string p = path.TrimEnd('\\') + "\\";
            string q = parent.TrimEnd('\\') + "\\";
            return p.StartsWith(q, StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>Папки данных: как в backend/app/user-data.ts и electron-updater.</summary>
    internal static class Paths
    {
        public static string Data
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), BuildInfo.DataDirName); }
        }

        /// <summary>Ollama, которую поставила сама ULTIMA (backend/services/ai/ai-service.ts).</summary>
        public static string OwnOllama
        {
            get { return Path.Combine(Data, "Ollama Core"); }
        }

        /// <summary>Скачанные обновления и копия установщика для обновления по разнице.</summary>
        public static string UpdaterCache
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), BuildInfo.PackageName + "-updater"); }
        }

        /// <summary>Папка Electron по имени пакета: её удаляет и штатный --delete-app-data.</summary>
        public static string PackageData
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), BuildInfo.PackageName); }
        }
    }

    internal static class Hints
    {
        /// <summary>
        /// Язык окна установки для первого запуска: backend читает setup.json, пока нет
        /// settings.json (backend/services/settings/settings-store.ts).
        /// </summary>
        public static void WriteLanguage(string language)
        {
            try
            {
                Directory.CreateDirectory(Paths.Data);
                string text = "{\"language\":\"" + (language == "en" ? "en" : "ru") + "\"}\n";
                File.WriteAllText(Path.Combine(Paths.Data, "setup.json"), text, new UTF8Encoding(false));
            }
            catch (Exception error)
            {
                Log.Write("language hint: " + error.Message);
            }
        }
    }

    internal static class Elevation
    {
        public static Process Start(string file, string args, string cwd, bool admin)
        {
            var info = new ProcessStartInfo(file, args);
            info.UseShellExecute = true;
            info.WorkingDirectory = cwd;
            if (admin && !Native.IsElevated) info.Verb = "runas";
            return Process.Start(info);
        }
    }

    internal static class Fs
    {
        /// <summary>Размер папки. Размер файла — по самому файлу: у записываемых он растёт.</summary>
        public static long DirSize(string dir)
        {
            long total = 0;
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return 0;
            var pending = new Stack<string>();
            pending.Push(dir);
            while (pending.Count > 0)
            {
                string current = pending.Pop();
                try
                {
                    foreach (string file in Directory.EnumerateFiles(current)) total += FileSize(file);
                    foreach (string child in Directory.EnumerateDirectories(current))
                    {
                        if ((File.GetAttributes(child) & FileAttributes.ReparsePoint) == 0) pending.Push(child);
                    }
                }
                catch (Exception)
                {
                    // Папку удалили или переименовали прямо сейчас.
                }
            }
            return total;
        }

        public static long FileSize(string path)
        {
            try
            {
                var file = new FileInfo(path);
                return file.Exists ? file.Length : 0;
            }
            catch (Exception)
            {
                return 0;
            }
        }

        /// <summary>Удалить файл или папку целиком; не вышло — путь в failures.</summary>
        public static bool TryDelete(string path, List<string> failures)
        {
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    if (File.Exists(path))
                    {
                        File.SetAttributes(path, FileAttributes.Normal);
                        File.Delete(path);
                    }
                    else if (Directory.Exists(path))
                    {
                        ClearReadOnly(path);
                        Directory.Delete(path, true);
                    }
                    return true;
                }
                catch (Exception error)
                {
                    if (attempt == 2) Log.Write("delete " + path + ": " + error.Message);
                    Thread.Sleep(300);
                }
            }
            if (failures != null) failures.Add(path);
            return false;
        }

        private static void ClearReadOnly(string dir)
        {
            foreach (string file in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
            {
                try
                {
                    FileAttributes attributes = File.GetAttributes(file);
                    if ((attributes & FileAttributes.ReadOnly) != 0) File.SetAttributes(file, attributes & ~FileAttributes.ReadOnly);
                }
                catch (Exception)
                {
                    // Удаление само скажет, что не вышло.
                }
            }
        }
    }
}
