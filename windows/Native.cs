using System;
using System.Runtime.InteropServices;

namespace Flimmer
{
    internal static class Native
    {
        internal static readonly IntPtr HWND_BROADCAST = new IntPtr(0xffff);
        internal static readonly uint ShowMessage = RegisterWindowMessage("Flimmer.Zeigen");

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern uint RegisterWindowMessage(string name);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        internal static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        internal static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] private static extern void mouse_event(uint flags, int x, int y, int data, UIntPtr extra);

        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

        internal static bool CtrlDown => (GetAsyncKeyState(0x11) & 0x8000) != 0;

        /// <summary>Hält eine Taste oder lässt sie los, nur für den Probelauf.</summary>
        internal static void Hold(byte key, bool down) => keybd_event(key, 0, down ? 0u : 2u, UIntPtr.Zero);

        /// <summary>Echter Mausklick, nur für den Probelauf.</summary>
        internal static void Click(int x, int y)
        {
            SetCursorPos(x, y);
            System.Threading.Thread.Sleep(80);
            mouse_event(2, 0, 0, 0, UIntPtr.Zero);
            mouse_event(4, 0, 0, 0, UIntPtr.Zero);
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hWnd, int attr, ref int value, int size);

        /// <summary>Dunkle Titelleiste im Fenstermodus.</summary>
        internal static void DarkTitle(IntPtr hWnd)
        {
            int on = 1;
            DwmSetWindowAttribute(hWnd, 20, ref on, sizeof(int));
            int black = 0;
            DwmSetWindowAttribute(hWnd, 35, ref black, sizeof(int));
        }
    }

    internal static class Keys
    {
        internal const uint Tab = 0x09, Escape = 0x1B, Home = 0x24, F1 = 0x70, F2 = 0x71, F4 = 0x73, F5 = 0x74, F11 = 0x7A, BrowserBack = 0xA6;
    }
}
