//! The notch and the normal sidebar share one top-level HWND. Tao retains
//! native caption/edge flags even for an undecorated top-level window.
use std::{cell::Cell, mem::size_of_val};
use windows_sys::Win32::{
    Foundation::{GetLastError, SetLastError, HWND},
    Graphics::Dwm::*,
    UI::WindowsAndMessaging::*,
};

const FRAME: u32 = WS_CAPTION | WS_THICKFRAME;
const EDGES: u32 = WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE;

#[derive(Clone, Copy)]
struct PanelChrome {
    frame: u32,
    edges: u32,
    policy: u32,
    corners: u32,
    border: u32,
}

thread_local! {
    static PANEL: Cell<Option<PanelChrome>> = const { Cell::new(None) };
}

fn attribute(hwnd: HWND, key: i32, default: u32) -> u32 {
    let mut value = default;
    let status = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            key as u32,
            (&mut value as *mut u32).cast(),
            size_of_val(&value) as u32,
        )
    };
    if status < 0 {
        default
    } else {
        value
    }
}

fn set_attribute(hwnd: HWND, key: i32, value: u32) {
    // Older Windows versions omit the optional corner and border attributes.
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            key as u32,
            (&value as *const u32).cast(),
            size_of_val(&value) as u32,
        )
    };
}

fn set_style(hwnd: HWND, key: i32, old: u32, new: u32) -> Result<(), &'static str> {
    if new != old {
        unsafe {
            SetLastError(0);
            if SetWindowLongW(hwnd, key, new as i32) == 0 && GetLastError() != 0 {
                return Err("无法切换刘海原生边框");
            }
        }
    }
    Ok(())
}

pub(super) fn prepare(hwnd: HWND, notch: bool) -> Result<SET_WINDOW_POS_FLAGS, &'static str> {
    let saved = PANEL.get();
    if !notch && saved.is_none() {
        return Ok(0);
    }
    let style = unsafe { GetWindowLongW(hwnd, GWL_STYLE) } as u32;
    let ex = unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32;
    if notch && saved.is_some() && style & FRAME == 0 && ex & EDGES == 0 {
        return Ok(0);
    }
    let panel = saved.unwrap_or_else(|| PanelChrome {
        frame: style & FRAME,
        edges: ex & EDGES,
        policy: attribute(
            hwnd,
            DWMWA_NCRENDERING_POLICY,
            DWMNCRP_USEWINDOWSTYLE as u32,
        ),
        corners: attribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DEFAULT as u32),
        border: attribute(hwnd, DWMWA_BORDER_COLOR, DWMWA_COLOR_DEFAULT),
    });
    // Change only native chrome. Focus, taskbar, topmost and transparency have
    // their own lifecycles; never restore an obsolete complete window style.
    let frame = (style & !FRAME) | if notch { 0 } else { panel.frame };
    let edges = (ex & !EDGES) | if notch { 0 } else { panel.edges };
    set_style(hwnd, GWL_STYLE, style, frame)?;
    if let Err(error) = set_style(hwnd, GWL_EXSTYLE, ex, edges) {
        let _ = set_style(hwnd, GWL_STYLE, frame, style);
        return Err(error);
    }
    set_attribute(
        hwnd,
        DWMWA_NCRENDERING_POLICY,
        if notch {
            DWMNCRP_DISABLED as u32
        } else {
            panel.policy
        },
    );
    set_attribute(
        hwnd,
        DWMWA_WINDOW_CORNER_PREFERENCE,
        if notch {
            DWMWCP_DONOTROUND as u32
        } else {
            panel.corners
        },
    );
    set_attribute(
        hwnd,
        DWMWA_BORDER_COLOR,
        if notch {
            DWMWA_COLOR_NONE
        } else {
            panel.border
        },
    );
    PANEL.set(notch.then_some(panel));
    Ok(SWP_FRAMECHANGED)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ptr::{null, null_mut};

    #[test]
    fn shared_window_restores_frame_without_undoing_unrelated_style_changes() {
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE,
                windows_sys::w!("STATIC"),
                null(),
                WS_POPUP | WS_CAPTION | WS_THICKFRAME,
                0,
                0,
                416,
                184,
                null_mut(),
                null_mut(),
                null_mut(),
                null(),
            );
            assert!(!hwnd.is_null());
            let frame = GetWindowLongW(hwnd, GWL_STYLE) as u32 & FRAME;
            let edges = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & EDGES;
            assert_eq!(prepare(hwnd, true).unwrap(), SWP_FRAMECHANGED);
            assert_eq!(GetWindowLongW(hwnd, GWL_STYLE) as u32 & FRAME, 0);
            assert_eq!(GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & EDGES, 0);
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            SetWindowLongW(hwnd, GWL_EXSTYLE, (ex | WS_EX_ACCEPTFILES) as i32);
            assert_eq!(prepare(hwnd, true).unwrap(), 0);
            assert_eq!(prepare(hwnd, false).unwrap(), SWP_FRAMECHANGED);
            assert_eq!(GetWindowLongW(hwnd, GWL_STYLE) as u32 & FRAME, frame);
            assert_eq!(
                GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & (EDGES | WS_EX_ACCEPTFILES),
                edges | WS_EX_ACCEPTFILES
            );
            assert_eq!(prepare(hwnd, false).unwrap(), 0);
            DestroyWindow(hwnd);
        }
    }
}
