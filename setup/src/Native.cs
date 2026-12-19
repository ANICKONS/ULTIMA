// Вызовы Windows: рамка окна, перетаскивание, DPI, выбор папки, права администратора.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Windows.Forms;

namespace UltimaSetup
{
    internal static class Native
    {
        public const int WM_DPICHANGED = 0x02E0;
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 2;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWA_BORDER_COLOR = 34;
        private const int DWMWCP_ROUND = 2;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int X;
            public int Y;
        }

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromPoint(POINT point, uint flags);

        [DllImport("shcore.dll")]
        private static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint dpiX, out uint dpiY);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(int left, int top, int right, int bottom, int width, int height);

        [DllImport("user32.dll")]
        private static extern int SetWindowRgn(IntPtr hWnd, IntPtr region, bool redraw);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string title);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int command);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        public static bool IsWindows11
        {
            get { return Environment.OSVersion.Version.Major >= 10 && Environment.OSVersion.Version.Build >= 22000; }
        }

        public static bool IsElevated
        {
            get
            {
                using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
                {
                    return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
        }

        /// <summary>
        /// Windows 11: скруглённые углы и тонкая рамка от DWM («dwm»). Windows 10: углы
        /// обрезает регион окна, рамку рисует страница («region»).
        /// </summary>
        public static string FrameKind
        {
            get { return IsWindows11 ? "dwm" : "region"; }
        }

        public static void StyleFrame(IntPtr hwnd)
        {
            if (!IsWindows11) return;
            int round = DWMWCP_ROUND;
            DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref round, 4);
            int border = 0x00332E2E; // COLORREF 0x00BBGGRR: rgb(46 46 51)
            DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref border, 4);
            int dark = 1;
            DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, 4);
        }

        public static void RoundRegion(Form form, int radius)
        {
            IntPtr region = CreateRoundRectRgn(0, 0, form.Width + 1, form.Height + 1, radius * 2, radius * 2);
            SetWindowRgn(form.Handle, region, true);
        }

        /// <summary>Перетаскивание окна за заголовок, нарисованный страницей.</summary>
        public static void BeginDrag(IntPtr hwnd)
        {
            if (Control.MouseButtons != MouseButtons.Left) return;
            ReleaseCapture();
            SendMessage(hwnd, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
        }

        public static int DpiFor(Screen screen)
        {
            try
            {
                var center = new POINT();
                center.X = screen.Bounds.Left + screen.Bounds.Width / 2;
                center.Y = screen.Bounds.Top + screen.Bounds.Height / 2;
                IntPtr monitor = MonitorFromPoint(center, 2);
                uint x, y;
                if (GetDpiForMonitor(monitor, 0, out x, out y) == 0 && x > 0) return (int)x;
            }
            catch (Exception)
            {
                // Старая Windows без shcore — 96.
            }
            return 96;
        }

        public static void ApplySuggestedBounds(IntPtr hwnd, IntPtr rect)
        {
            var r = (RECT)Marshal.PtrToStructure(rect, typeof(RECT));
            SetWindowPos(hwnd, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, SWP_NOZORDER | SWP_NOACTIVATE);
        }

        /// <summary>Второй запуск: показать уже открытое окно.</summary>
        public static void ActivateOtherWindow()
        {
            foreach (string title in Texts.AllTitles)
            {
                IntPtr hwnd = FindWindow(null, title);
                if (hwnd == IntPtr.Zero) continue;
                if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
                SetForegroundWindow(hwnd);
                return;
            }
        }

        /// <summary>
        /// Запуск программы без прав администратора. Окно удаления и окно установки, запущенное
        /// «от имени администратора», повышены: тогда открываем через Проводник, он не повышен.
        /// </summary>
        public static void StartAsUser(string exe)
        {
            ProcessStartInfo info;
            if (IsElevated)
            {
                info = new ProcessStartInfo("explorer.exe", CommandLine.Quote(exe));
            }
            else
            {
                info = new ProcessStartInfo(exe);
                info.WorkingDirectory = System.IO.Path.GetDirectoryName(exe);
            }
            info.UseShellExecute = true;
            using (Process.Start(info))
            {
                // Только запустить.
            }
        }

        public static void ScheduleDelete(string dir)
        {
            try
            {
                var info = new ProcessStartInfo("cmd.exe", "/d /c ping -n 6 127.0.0.1 >nul & rd /s /q \"" + dir + "\"");
                // Текущая папка cmd не может быть удаляемой: иначе останется пустая папка.
                info.WorkingDirectory = System.IO.Path.GetTempPath();
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.WindowStyle = ProcessWindowStyle.Hidden;
                using (Process.Start(info))
                {
                    // Только запустить.
                }
            }
            catch (Exception error)
            {
                Log.Write("schedule delete: " + error.Message);
            }
        }

        public static Color Background
        {
            get { return Color.FromArgb(11, 11, 13); }
        }
    }

    /// <summary>Выбор папки — диалог Windows Vista+ (IFileOpenDialog), а не старое дерево папок.</summary>
    internal static class FolderPicker
    {
        private const uint FOS_NOCHANGEDIR = 0x00000008;
        private const uint FOS_PICKFOLDERS = 0x00000020;
        private const uint FOS_FORCEFILESYSTEM = 0x00000040;
        private const uint FOS_PATHMUSTEXIST = 0x00000800;
        private const uint SIGDN_FILESYSPATH = 0x80058000;

        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
        private class FileOpenDialog
        {
        }

        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileDialog
        {
            [PreserveSig]
            int Show(IntPtr parent);
            void SetFileTypes(uint count, IntPtr filters);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem item);
            void SetFolder(IShellItem item);
            void GetFolder(out IShellItem item);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void GetResult(out IShellItem item);
            void AddPlace(IShellItem item, int place);
            void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string extension);
            void Close(int result);
            void SetClientGuid(ref Guid guid);
            void ClearClientData();
            void SetFilter(IntPtr filter);
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler(IntPtr context, ref Guid handler, ref Guid riid, out IntPtr result);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint type, [MarshalAs(UnmanagedType.LPWStr)] out string name);
            void GetAttributes(uint mask, out uint attributes);
            void Compare(IShellItem other, uint hint, out int order);
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid riid, out IShellItem item);

        public static string Pick(IntPtr owner, string title, string button, string start)
        {
            var dialog = (IFileDialog)new FileOpenDialog();
            try
            {
                dialog.SetOptions(FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
                dialog.SetTitle(title);
                dialog.SetOkButtonLabel(button);
                if (!string.IsNullOrEmpty(start))
                {
                    try
                    {
                        Guid riid = typeof(IShellItem).GUID;
                        IShellItem folder;
                        SHCreateItemFromParsingName(start, IntPtr.Zero, ref riid, out folder);
                        dialog.SetFolder(folder);
                        Marshal.ReleaseComObject(folder);
                    }
                    catch (Exception)
                    {
                        // Папки нет — диалог откроется там, где был в прошлый раз.
                    }
                }
                if (dialog.Show(owner) != 0) return null;
                IShellItem result;
                dialog.GetResult(out result);
                string path;
                result.GetDisplayName(SIGDN_FILESYSPATH, out path);
                Marshal.ReleaseComObject(result);
                return path;
            }
            finally
            {
                Marshal.ReleaseComObject(dialog);
            }
        }
    }
}
