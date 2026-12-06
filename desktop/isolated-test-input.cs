using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Microsoft.Win32;

namespace YunQiVerification
{
    public static class IsolatedTestInput
    {
        // Bind consent to this disposable guest, not to a switch that can enable the host desktop.
        private static readonly Lazy<Guid> Guest = new Lazy<Guid>(ReadSandboxIdentity);

        private static Guid ReadSandboxIdentity()
        {
            const string control = @"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control";
            const string bios = @"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\BIOS";
            Guid id;
            if (!Object.Equals(Registry.GetValue(control, "ContainerType", null), 4) ||
                !Guid.TryParse(Registry.GetValue(control, "ContainerId", null) as string, out id) ||
                !Object.Equals(Registry.GetValue(bios, "SystemManufacturer", null), "Microsoft Corporation") ||
                !Object.Equals(Registry.GetValue(bios, "SystemProductName", null), "Virtual Machine"))
                return Guid.Empty;
            using (var identity = WindowsIdentity.GetCurrent())
            using (var process = Process.GetCurrentProcess())
            {
                if (process.SessionId == 0 || !Environment.UserInteractive || identity.User == null ||
                    !identity.User.Value.EndsWith("-504", StringComparison.Ordinal) ||
                    !String.Equals(identity.Name, Environment.MachineName + @"\WDAGUtilityAccount", StringComparison.OrdinalIgnoreCase))
                    return Guid.Empty;
            }
            return id;
        }

        [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")] private static extern IntPtr GetThreadDesktop(uint threadId);
        [DllImport("user32.dll", EntryPoint="GetUserObjectInformationW")]
        private static extern bool GetDesktopInfo(IntPtr desktop, int index, out int value, int size, out uint needed);

        public static Guid Require()
        {
            Guid requested;
            int receivesInput;
            uint needed;
            if (!Guid.TryParseExact(Environment.GetEnvironmentVariable("YUNQI_TEST_INPUT_CONTAINER_ID"), "D", out requested) ||
                requested == Guid.Empty || requested != Guest.Value ||
                !GetDesktopInfo(GetThreadDesktop(GetCurrentThreadId()), 6 /* UOI_IO */, out receivesInput, 4, out needed) ||
                receivesInput == 0)
                throw new InvalidOperationException("NOT_RUN: physical input requires the active input desktop of the explicitly selected Windows Sandbox test guest.");
            return requested;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MouseInput
        {
            public int X, Y;
            public uint Data, Flags, Time;
            public UIntPtr Extra;
        }
        [StructLayout(LayoutKind.Sequential)]
        private struct Input { public uint Type; public MouseInput Mouse; }
        [DllImport("user32.dll", EntryPoint="SetCursorPos")] private static extern bool MoveNative(int x, int y);
        [DllImport("user32.dll", SetLastError=true)]
        private static extern uint SendInput(uint count, Input[] inputs, int size);

        public static bool Move(int x, int y)
        {
            Require();
            return MoveNative(x, y);
        }

        public static void Button(uint flags) { Send(new[] { flags }, UIntPtr.Zero); }
        public static void Click(uint down, uint up, UIntPtr marker) { Send(new[] { down, up }, marker); }

        private static void Send(uint[] flags, UIntPtr marker)
        {
            var inputs = new Input[flags.Length];
            for (int i = 0; i < inputs.Length; i++)
                inputs[i].Mouse = new MouseInput { Flags = flags[i], Extra = marker };
            Require();
            if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length)
                throw new InvalidOperationException("The isolated desktop did not accept the entire input batch.");
        }
    }
}
