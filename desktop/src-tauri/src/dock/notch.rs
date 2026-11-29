//! Both notch silhouettes share one top-centered HWND and WebView viewport.
//! Only the input/paint region changes as the pointer opens or closes the preview.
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

    pub(super) fn canvas_bounds(screen: &Screen) -> RECT {
        let (body, height, _) = Self::Preview.body();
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

    fn region(self, canvas_width: i32, canvas_height: i32, screen: &Screen) -> HRGN {
        let (body, logical_height, logical_radius) = self.body();
        let width = screen.pixels(body + 2 * EAR).min(canvas_width);
        let height = screen.pixels(logical_height).min(canvas_height);
        let offset = (canvas_width - width) / 2;
        let scale = f64::from(screen.dpi) / 96.;
        let ear = (f64::from(EAR) * scale).min(f64::from(width) / 2.);
        let radius = (f64::from(logical_radius) * scale)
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
        for point in &mut left {
            point.x += offset;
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
    screen: &Screen,
    redraw: bool,
) -> Result<(), &'static str> {
    let key = notch.map(|shape| {
        (
            shape,
            bounds.right - bounds.left,
            bounds.bottom - bounds.top,
            screen.dpi,
        )
    });
    if INSTALLED.get() == key {
        return Ok(());
    }
    let region = match key {
        Some((shape, width, height, _)) => {
            let region = shape.region(width, height, screen);
            if region.is_null() {
                return Err("无法创建刘海窗口区域");
            }
            region
        }
        None => null_mut(), // Restore the full rectangular panel.
    };
    // Windows owns the region on success; the caller owns it on failure.
    if unsafe { SetWindowRgn(hwnd, region, i32::from(redraw)) } == 0 {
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

    fn screen(dpi: i32, width: i32) -> Screen {
        Screen {
            name: "upper-left".into(),
            monitor: RECT {
                left: -2401,
                top: -1080,
                right: -2401 + width,
                bottom: 0,
            },
            work: RECT {
                left: -2300,
                top: -1020,
                right: -2401 + width,
                bottom: 0,
            },
            dpi,
        }
    }

    #[test]
    fn notch_canvas_stays_at_preview_size_and_the_physical_monitor_top_center() {
        for dpi in [96, 110, 120, 144, 168, 192] {
            for width in [2001, 305] {
                let screen = screen(dpi, width);
                let r = Notch::canvas_bounds(&screen);
                assert_eq!(r.right - r.left, screen.pixels(372).min(width));
                assert_eq!(r.bottom - r.top, screen.pixels(88));
                assert_eq!(r.top, -1080);
                assert!((r.left + r.right - screen.monitor.left - screen.monitor.right).abs() <= 1);
            }
        }
    }

    #[test]
    fn only_the_centered_silhouette_receives_input_in_the_fixed_canvas() {
        for dpi in [96, 110, 120, 144, 168, 192] {
            for monitor_width in [2001, 305] {
                let screen = screen(dpi, monitor_width);
                let canvas_w = screen.pixels(372).min(monitor_width);
                let canvas_h = screen.pixels(88);
                for (shape, logical_w, logical_h) in
                    [(Notch::Compact, 196, 28), (Notch::Preview, 372, 88)]
                {
                    let w = screen.pixels(logical_w).min(canvas_w);
                    let h = screen.pixels(logical_h);
                    let left = (canvas_w - w) / 2;
                    let right = left + w;
                    let ear = screen.pixels(12);
                    let region = shape.region(canvas_w, canvas_h, &screen);
                    assert!(!region.is_null());
                    let inside = |x, y| unsafe { PtInRegion(region, x, y) != 0 };
                    for x in 0..canvas_w {
                        assert_eq!(inside(x, 0), (left..right).contains(&x));
                    }
                    for x in [left, right - 1] {
                        assert!(!inside(x, 1));
                        assert!(!inside(x, h / 2));
                    }
                    assert!(!inside(left + ear, h - 1));
                    assert!(!inside(right - 1 - ear, h - 1));
                    assert!(inside(left + w / 2, h - 1));
                    assert!((0..canvas_w).all(|x| !inside(x, h)));
                    unsafe {
                        DeleteObject(region);
                    }
                }
            }
        }
    }
}
