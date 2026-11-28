//! Host geometry for the two CSS silhouettes. WebView2 animates inside the larger
//! window. Only the two endpoints require a native resize and a new input region.
use super::Screen;
use std::{cell::Cell, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{CreatePolygonRgn, DeleteObject, SetWindowRgn, HRGN, WINDING},
};

const EAR: i32 = 12;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Notch {
    Compact,
    Preview,
}

impl Notch {
    fn body(self) -> (i32, i32, i32) {
        match self {
            Self::Compact => (172, 28, 12),
            Self::Preview => (348, 88, 22),
        }
    }

    pub(super) fn bounds(self, screen: &Screen) -> RECT {
        let (body, height, _) = self.body();
        let m = screen.monitor;
        let width = screen.pixels(body + 2 * EAR).min(m.right - m.left);
        let left = m.left + (m.right - m.left - width) / 2;
        RECT {
            left,
            top: m.top,
            right: left + width,
            bottom: m.top + screen.pixels(height).min(m.bottom - m.top),
        }
    }

    fn region(self, width: i32, height: i32, dpi: i32) -> HRGN {
        let scale = f64::from(dpi) / 96.;
        let ear = (f64::from(EAR) * scale).min(f64::from(width) / 2.);
        let radius = (f64::from(self.body().2) * scale)
            .min(f64::from(width) / 2. - ear)
            .min(f64::from(height));
        // For each device-pixel row keep the outer edge of the CSS antialias
        // fringe. Both arcs have a monotonically increasing inset. A staircase
        // polygon with integer coordinates is an exact union of these scanlines.
        let mut left = vec![POINT { x: 0, y: 0 }];
        let mut previous = 0;
        for row in 1..height {
            let y = f64::from(row);
            let inset = if y < ear {
                (ear * ear - (ear - y).powi(2)).max(0.).sqrt()
            } else {
                let dy = (y - (f64::from(height) - radius)).max(0.);
                ear + radius - (radius * radius - dy * dy).max(0.).sqrt()
            };
            let x = inset.floor() as i32;
            if x != previous {
                left.push(POINT {
                    x: previous,
                    y: row,
                });
                left.push(POINT { x, y: row });
                previous = x;
            }
        }
        left.push(POINT {
            x: previous,
            y: height,
        });
        let count = left.len();
        for index in (0..count).rev() {
            let POINT { x, y } = left[index];
            left.push(POINT { x: width - x, y });
        }
        unsafe { CreatePolygonRgn(left.as_ptr(), left.len() as i32, WINDING) }
    }
}

type RegionKey = (Notch, i32, i32, i32);
thread_local! {
    static INSTALLED: Cell<Option<RegionKey>> = const { Cell::new(None) };
}

pub(super) fn apply_region(
    hwnd: HWND,
    notch: Option<Notch>,
    bounds: &RECT,
    dpi: i32,
) -> Result<(), &'static str> {
    let key = notch.map(|shape| {
        (
            shape,
            bounds.right - bounds.left,
            bounds.bottom - bounds.top,
            dpi,
        )
    });
    if INSTALLED.get() == key {
        return Ok(());
    }
    let region = match key {
        Some((shape, width, height, dpi)) => {
            let region = shape.region(width, height, dpi);
            if region.is_null() {
                return Err("无法创建刘海窗口区域");
            }
            region
        }
        None => null_mut(), // Restore the full rectangular panel.
    };
    // Windows owns the region on success; the caller owns it on failure.
    if unsafe { SetWindowRgn(hwnd, region, 1) } == 0 {
        if !region.is_null() {
            unsafe { DeleteObject(region) };
        }
        return Err("无法更新刘海窗口区域");
    }
    INSTALLED.set(key);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Graphics::Gdi::PtInRegion;

    #[test]
    fn compact_and_preview_share_the_physical_monitor_top_and_center() {
        for dpi in [96, 120, 144, 168, 192] {
            let screen = Screen {
                name: "upper-left".into(),
                monitor: RECT {
                    left: -2401,
                    top: -1080,
                    right: -400,
                    bottom: 0,
                },
                work: RECT {
                    left: -2300,
                    top: -1020,
                    right: -400,
                    bottom: 0,
                },
                dpi,
            };
            for (state, width, height) in [(Notch::Compact, 196, 28), (Notch::Preview, 372, 88)] {
                let r = state.bounds(&screen);
                assert_eq!(r.right - r.left, screen.pixels(width));
                assert_eq!(r.bottom - r.top, screen.pixels(height));
                assert_eq!(r.top, -1080);
                assert!((r.left + r.right - screen.monitor.left - screen.monitor.right).abs() <= 1);
            }
        }
    }

    #[test]
    fn native_hit_region_covers_the_top_row_but_passes_the_ear_and_bottom_cutouts() {
        for dpi in [96, 120, 144, 168, 192] {
            for (shape, w, h) in [(Notch::Compact, 196, 28), (Notch::Preview, 372, 88)] {
                let (w, h) = (w * dpi / 96, h * dpi / 96);
                let ear = 12 * dpi / 96;
                let region = shape.region(w, h, dpi);
                assert!(!region.is_null());
                let inside = |x, y| unsafe { PtInRegion(region, x, y) != 0 };
                assert!((0..w).all(|x| inside(x, 0)));
                for x in [0, w - 1] {
                    assert!(!inside(x, 1));
                    assert!(!inside(x, h / 2));
                }
                assert!(!inside(ear, h - 1));
                assert!(!inside(w - 1 - ear, h - 1));
                assert!(inside(w / 2, h - 1));
                assert!(!inside(w / 2, h));
                unsafe {
                    DeleteObject(region);
                }
            }
        }
    }
}
