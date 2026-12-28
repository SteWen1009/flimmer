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
        internal const uint Escape = 0x1B, Home = 0x24, F1 = 0x70, F2 = 0x71, F4 = 0x73, F5 = 0x74, F11 = 0x7A, BrowserBack = 0xA6;
    }
}
