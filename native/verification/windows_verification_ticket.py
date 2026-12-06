"""Read and pin the Windows acceptance owner's ticket for a delegated window check."""
from contextlib import contextmanager
import ctypes
from ctypes import wintypes
import json
import msvcrt
import os
from pathlib import Path
import re


@contextmanager
def hold_window_ticket(pid, run_id):
    if pid <= 0 or not re.fullmatch(r"[0-9a-f]{32}", run_id):
        raise ValueError("Expected the host PID and issued window verification run ID")
    path = Path(os.environ["LOCALAPPDATA"], "YunQi", "window-verification", f"{pid}.lease")
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    create_file = kernel.CreateFileW
    create_file.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                            wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE)
    create_file.restype = wintypes.HANDLE
    # OPEN_EXISTING for read; share the owner's write and pending delete.
    handle = create_file(str(path), 0x80000000, 1 | 2 | 4, None, 3, 0, None)
    if handle == wintypes.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        descriptor = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except OSError:
        kernel.CloseHandle(wintypes.HANDLE(handle))
        raise
    with os.fdopen(descriptor, encoding="utf-8") as stream:
        ticket = json.load(stream)
        if (ticket.get("processId") != pid or ticket.get("runId") != run_id
                or not re.fullmatch(r"[0-9a-f]{16}", ticket.get("generation", ""))):
            raise ValueError(f"This verification run does not own PID {pid}")
        yield
