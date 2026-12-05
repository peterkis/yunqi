public static partial class Probe
{
    public static bool ClickWindow(IntPtr expected, int x, int y)
    {
        if (expected == IntPtr.Zero || Hit(x, y) != expected) return false;
        if (!SetCursorPos(x, y)) throw new InvalidOperationException("Cannot position the pointer for the click");
        if (Hit(x, y) != expected) return false;
        var point = Cursor();
        if (point.X != x || point.Y != y) return false;

        mouse_event(2, 0, 0, 0, UIntPtr.Zero);
        mouse_event(4, 0, 0, 0, UIntPtr.Zero);
        return true;
    }

    public static bool ClickReaches(InputBackdrop backdrop, int x, int y)
    {
        var before = backdrop.Presses;
        if (!ClickWindow(backdrop.Handle, x, y)) return false;
        var wait = Stopwatch.StartNew();
        while (backdrop.Presses == before && wait.ElapsedMilliseconds < 750)
        {
            Application.DoEvents();
            Thread.Sleep(1);
        }
        return backdrop.Presses == before + 1;
    }
}
