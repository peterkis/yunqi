using System;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using YunQiVerification;

public static partial class Probe
{
    public static bool ClickWindow(IntPtr expected, int x, int y)
    {
        return ClickWindow(expected, x, y, BackdropClickReceipt.NewTag());
    }

    private static bool ClickWindow(IntPtr expected, int x, int y, UIntPtr marker)
    {
        IsolatedTestInput.Require();
        if (expected == IntPtr.Zero || Hit(x, y) != expected) return false;
        if (!IsolatedTestInput.Move(x, y)) throw new InvalidOperationException("Cannot position the pointer for the click");
        if (Hit(x, y) != expected) return false;
        var point = Cursor();
        if (point.X != x || point.Y != y) return false;

        IsolatedTestInput.Click(2, 4, marker);
        return true;
    }

    public static bool ClickReaches(InputBackdrop backdrop, int x, int y)
    {
        var receipt = backdrop.BeginReceipt(x, y);
        try
        {
            if (!ClickWindow(backdrop.Handle, x, y, receipt.Tag)) receipt.Reject("Click point changed before sending");
            var wait = Stopwatch.StartNew();
            while (!receipt.Passed && receipt.Error == null && wait.ElapsedMilliseconds < 750)
            {
                Application.DoEvents();
                Thread.Sleep(1);
            }
            if (!receipt.Passed) receipt.Reject("No complete marked pair arrived at the requested point");
            return receipt.Passed;
        }
        catch (Exception error) { receipt.Reject(error.Message); throw; }
        finally { backdrop.EndReceipt(); }
    }
}
