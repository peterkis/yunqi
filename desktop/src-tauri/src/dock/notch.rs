//! Install the outline that WebView2 is about to paint. The HWND and its client
//! surface stay fixed throughout the motion; GDI supplies only a binary clip.
use super::Screen;
use serde::{Deserialize, Serialize};
use std::{cell::Cell, mem, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{
        CombineRgn, CreatePolygonRgn, CreateRectRgn, DeleteObject, EqualRgn, GetWindowRgn,
        OffsetRgn, SetWindowRgn, HRGN, RGN_AND, RGN_OR, WINDING,
    },
    UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::GetClientRect},
};

const CANVAS_WIDTH: i32 = 416;
const CANVAS_HEIGHT: i32 = 184;
// Device pixels, independent of monitor DPI. The SVG's antialias coverage and
// half-DIP rim need to survive GDI's binary polygon rounding.
const FRINGE: i32 = 2;
const EAR: f64 = 10.0;

pub(super) fn canvas_bounds(screen: &Screen) -> RECT {
    let m = screen.monitor;
    let width = screen.pixels(CANVAS_WIDTH).min(m.right - m.left);
    let left = m.left + (m.right - m.left - width) / 2;
    RECT {
        left,
        top: m.top,
        right: left + width,
        bottom: m.top + screen.pixels(CANVAS_HEIGHT).min(m.bottom - m.top),
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Shape {
    width: f64,
    height: f64,
    radius: f64,
    points: Vec<[f64; 2]>,
}

impl Shape {
    fn validate(&self) -> Result<(), &'static str> {
        if !(1.0..=f64::from(CANVAS_WIDTH) - 2.0 * EAR).contains(&self.width)
            || !(1.0..=f64::from(CANVAS_HEIGHT)).contains(&self.height)
            || !(0.0..=92.0).contains(&self.radius)
            || !(3..=256).contains(&self.points.len())
            || self.points.iter().any(|&[x, y]| {
                !(-EAR - 0.01..=self.width + EAR + 0.01).contains(&x)
                    || !(-0.01..=self.height + 0.01).contains(&y)
            })
        {
            return Err("刘海轮廓超出可用范围");
        }
        Ok(())
    }

    fn outline(&self, canvas_width: i32, scale: f64) -> Result<Region, &'static str> {
        let left = (f64::from(canvas_width) - self.width * scale) / 2.0;
        let points: Vec<POINT> = self
            .points
            .iter()
            .map(|&[x, y]| POINT {
                x: (left + x * scale).round() as i32,
                y: (y * scale).round() as i32,
            })
            .collect();
        Region::owned(unsafe { CreatePolygonRgn(points.as_ptr(), points.len() as i32, WINDING) })
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Frame {
    epoch: u64,
    sequence: u64,
    commit: bool,
    #[serde(rename = "settledCompact", default)]
    settled_compact: bool,
    shape: Shape,
    previous: Option<Shape>,
    earlier: Option<Shape>,
    #[serde(rename = "shadowAlpha", default)]
    shadow_alpha: f64,
}

impl Frame {
    pub(super) fn initial(epoch: u64, shape: Shape) -> Result<Self, &'static str> {
        shape.validate()?;
        Ok(Self {
            epoch,
            sequence: 0,
            commit: true,
            settled_compact: true,
            shape,
            previous: None,
            earlier: None,
            shadow_alpha: 0.0,
        })
    }

    pub(super) fn accepts(&self, next: &Frame) -> bool {
        next.sequence > 0
            && (next.epoch > self.epoch
                || (next.epoch == self.epoch && !self.commit && next.sequence > self.sequence))
    }

    pub(super) fn is_idle_compact(&self) -> bool {
        self.commit && self.settled_compact
    }

    pub(super) fn shadow(&self) -> (f64, f64, f64, f64) {
        (
            self.shape.width,
            self.shape.height,
            self.shape.radius,
            self.shadow_alpha,
        )
    }

    fn region(&self, width: i32, height: i32, scale: f64) -> Result<Region, &'static str> {
        if !(0.0..=1.0).contains(&self.shadow_alpha) {
            return Err("阴影强度无效");
        }
        self.shape.validate()?;
        let contours = self.shape.outline(width, scale)?;
        if !self.commit {
            for older in [&self.previous, &self.earlier].into_iter().flatten() {
                older.validate()?;
                contours.union(&older.outline(width, scale)?)?;
            }
        }
        // Square dilation is separable. Combining five horizontal translations
        // then five vertical translations gives the same fringe as 25 copies.
        let widened = contours.dilated_along(1, 0)?;
        let region = widened.dilated_along(0, 1)?;
        let clip = Region::rect(width, height)?;
        if unsafe { CombineRgn(region.0, region.0, clip.0, RGN_AND) } == 0 {
            return Err("无法限制刘海轮廓范围");
        }
        Ok(region)
    }
}

struct Region(HRGN);
impl Region {
    fn owned(handle: HRGN) -> Result<Self, &'static str> {
        if handle.is_null() {
            Err("无法创建刘海窗口区域")
        } else {
            Ok(Self(handle))
        }
    }
    fn rect(width: i32, height: i32) -> Result<Self, &'static str> {
        Self::owned(unsafe { CreateRectRgn(0, 0, width, height) })
    }
    fn union(&self, other: &Self) -> Result<(), &'static str> {
        if unsafe { CombineRgn(self.0, self.0, other.0, RGN_OR) } == 0 {
            return Err("无法合并刘海轮廓");
        }
        Ok(())
    }
    fn dilated_along(self, dx: i32, dy: i32) -> Result<Self, &'static str> {
        let result = Self::rect(0, 0)?;
        let mut previous = 0;
        for shift in -FRINGE..=FRINGE {
            let delta = shift - previous;
            if unsafe { OffsetRgn(self.0, delta * dx, delta * dy) } == 0 {
                return Err("无法扩展刘海轮廓");
            }
            result.union(&self)?;
            previous = shift;
        }
        Ok(result)
    }
}

impl Drop for Region {
    fn drop(&mut self) {
        unsafe {
            DeleteObject(self.0);
        }
    }
}

thread_local! {
    static MASKED: Cell<bool> = const { Cell::new(false) };
}

pub(super) fn install(hwnd: HWND, frame: Option<&Frame>, redraw: bool) -> Result<(), &'static str> {
    if let Some(frame) = frame {
        let mut client = RECT::default();
        let dpi = unsafe { GetDpiForWindow(hwnd) };
        if dpi == 0 || unsafe { GetClientRect(hwnd, &mut client) } == 0 {
            return Err("无法读取刘海窗口画布");
        }
        let wanted = frame.region(
            client.right - client.left,
            client.bottom - client.top,
            f64::from(dpi) / 96.0,
        )?;
        let current = Region::rect(0, 0)?;
        if unsafe { GetWindowRgn(hwnd, current.0) > 0 && EqualRgn(current.0, wanted.0) != 0 } {
            return Ok(());
        }
        if unsafe { SetWindowRgn(hwnd, wanted.0, i32::from(redraw)) } == 0 {
            return Err("无法更新刘海窗口区域");
        }
        // Windows now owns wanted. Every temporary or failed region is freed by Drop.
        mem::forget(wanted);
        MASKED.set(true);
    } else if MASKED.get() {
        if unsafe { SetWindowRgn(hwnd, null_mut(), i32::from(redraw)) } == 0 {
            return Err("无法恢复侧栏窗口区域");
        }
        MASKED.set(false);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Graphics::Gdi::PtInRegion;

    fn sample(width: f64, height: f64, ear: f64) -> Shape {
        // Inset bottom corners and concave shoulders expose both edge directions.
        Shape {
            width,
            height,
            radius: 16.0,
            points: vec![
                [-ear, 0.0],
                [width + ear, 0.0],
                [width, ear],
                [width, height - 16.0],
                [width - 16.0, height],
                [16.0, height],
                [0.0, height - 16.0],
                [0.0, ear],
            ],
        }
    }

    #[test]
    fn care_regions_grow_horizontally_and_release_the_widened_hit_area() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            let width = (CANVAS_WIDTH as f64 * scale) as i32;
            let height = (CANVAS_HEIGHT as f64 * scale) as i32;
            let compact = sample(187.6, 36.0, 7.0);
            let mut frame = Frame {
                epoch: 3,
                sequence: 1,
                commit: true,
                settled_compact: false,
                shape: sample(372.0, 36.0, 7.0),
                previous: None,
                earlier: None,
                shadow_alpha: 0.0,
            };
            let care = frame.region(width, height, scale).unwrap();
            let side = width / 2 + (140.0 * scale).round() as i32;
            let row = (18.0 * scale).round() as i32;
            let bottom = (36.0 * scale).round() as i32;
            assert!(!frame.is_idle_compact());
            assert_ne!(unsafe { PtInRegion(care.0, side, row) }, 0);
            assert_eq!(unsafe { PtInRegion(care.0, width / 2, bottom + FRINGE) }, 0);

            frame.previous = Some(frame.shape);
            frame.shape = compact;
            frame.commit = false;
            let overlap = frame.region(width, height, scale).unwrap();
            assert_ne!(unsafe { PtInRegion(overlap.0, side, row) }, 0);
            frame.commit = true;
            frame.settled_compact = true;
            let settled = frame.region(width, height, scale).unwrap();
            assert_eq!(unsafe { PtInRegion(settled.0, side, row) }, 0);
            assert!(frame.is_idle_compact());
        }
    }

    #[test]
    fn mask_keeps_physical_fringe_and_releases_old_contour_after_paint() {
        for scale in [1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 3.0] {
            let w = (CANVAS_WIDTH as f64 * scale) as i32;
            let h = (CANVAS_HEIGHT as f64 * scale) as i32;
            let mut frame = Frame {
                epoch: 4,
                sequence: 1,
                commit: false,
                settled_compact: false,
                shadow_alpha: 1.0,
                previous: Some(sample(280.0, 80.0, 8.0)),
                earlier: Some(sample(372.0, 168.0, 10.0)),
                shape: sample(187.6, 36.0, 7.0),
            };
            let handoff = frame.region(w, h, scale).unwrap();
            let inside_old = (100.0 * scale) as i32;
            assert_ne!(unsafe { PtInRegion(handoff.0, w / 2, inside_old) }, 0);
            assert_eq!(unsafe { PtInRegion(handoff.0, 0, h / 2) }, 0);
            frame.commit = true;
            let settled = frame.region(w, h, scale).unwrap();
            assert_eq!(unsafe { PtInRegion(settled.0, w / 2, inside_old) }, 0);
            let edge = (36.0 * scale).round() as i32;
            for offset in [0, 1] {
                assert_ne!(unsafe { PtInRegion(settled.0, w / 2, edge + offset) }, 0);
            }
            assert_eq!(unsafe { PtInRegion(settled.0, w / 2, edge + 2) }, 0);
            // These pixels belonged to the old 268-DIP body. Closing must
            // release them, including the top edge beside the narrower ears.
            for x in [-120.0, 120.0] {
                let beside = (f64::from(w) / 2.0 + x * scale).round() as i32;
                assert_eq!(unsafe { PtInRegion(settled.0, beside, 0) }, 0);
                assert_eq!(unsafe { PtInRegion(settled.0, beside, edge / 2) }, 0);
            }
            // A point inside the compact bounding box can be outside its cutaway corner.
            let left = ((f64::from(w) - 187.6 * scale) / 2.0).round() as i32;
            assert_eq!(unsafe { PtInRegion(settled.0, left, edge - 1) }, 0);
        }
    }
}
