using System;
using System.Drawing;
using System.Globalization;
using System.Threading;

public sealed class BackdropButtonDelivery
{
    public long Hwnd { get; private set; }
    public string Marker { get; private set; }
    public Point Screen { get; private set; }
    public Point Client { get; private set; }
    public bool InjectedMouse { get; private set; }

    internal BackdropButtonDelivery(IntPtr hwnd, UIntPtr marker, Point screen, Point client, bool injectedMouse)
    {
        Hwnd = hwnd.ToInt64();
        Marker = marker.ToUInt64().ToString("X", CultureInfo.InvariantCulture);
        Screen = screen;
        Client = client;
        InjectedMouse = injectedMouse;
    }
}

public sealed class BackdropClickReceipt
{
    private static int nextTag = BitConverter.ToInt32(Guid.NewGuid().ToByteArray(), 0);
    internal readonly UIntPtr Tag;
    public long ExpectedHwnd { get; private set; }
    public string Marker { get { return Tag.ToUInt64().ToString("X", CultureInfo.InvariantCulture); } }
    public Point ExpectedScreen { get; private set; }
    public Point ExpectedClient { get; private set; }
    public BackdropButtonDelivery Down { get; private set; }
    public BackdropButtonDelivery Up { get; private set; }
    public string Error { get; private set; }
    public bool Passed { get { return Down != null && Up != null && Error == null; } }

    internal static UIntPtr NewTag()
    {
        // The sandbox's Win32 message queue returns the low DWORD even for a 64-bit sender.
        // Send a nonzero positive value that round-trips exactly and changes on every probe.
        uint value;
        do { value = unchecked((uint)Interlocked.Increment(ref nextTag)) & 0x7fffffffU; } while (value == 0);
        return new UIntPtr(value);
    }

    internal BackdropClickReceipt(IntPtr hwnd, Point screen, Point client)
    {
        Tag = NewTag();
        ExpectedHwnd = hwnd.ToInt64();
        ExpectedScreen = screen;
        ExpectedClient = client;
    }

    internal void Reject(string reason) { if (Error == null) Error = reason; }

    internal void Observe(bool down, IntPtr hwnd, UIntPtr tag, Point screen, Point client, bool injectedMouse)
    {
        if (tag != Tag || Error != null) return;
        var delivery = new BackdropButtonDelivery(hwnd, tag, screen, client, injectedMouse);
        if (down)
        {
            if (Down != null) { Reject("Duplicate marked button-down"); return; }
            Down = delivery;
        }
        else
        {
            if (Up != null) { Reject("Duplicate marked button-up"); return; }
            Up = delivery;
            if (Down == null) Reject("Button-up arrived before its marked button-down");
        }
        if (!injectedMouse || delivery.Hwnd != ExpectedHwnd || screen != ExpectedScreen || client != ExpectedClient)
            Reject("The delivered marker has a different input source, HWND or position");
    }
}
