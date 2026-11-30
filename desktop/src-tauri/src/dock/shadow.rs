//! A compositor layer below the interactive notch. Its transparent pixels and
//! its visible penumbra both pass input through to the application underneath.
use super::shadow_raster::{render, ShadowSpec, MARGIN};
use std::{cell::{Cell, RefCell}, ffi::c_void, mem::size_of, ptr::{null, null_mut}, time::{Duration, Instant}};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT, SIZE},
    Graphics::Gdi::*,
    UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
};

pub(super) const TIMER: usize = 0x5953;
const IDLE: Duration = Duration::from_millis(500);

struct Layer {
    hwnd: HWND,
    dc: HDC,
    bitmap: HBITMAP,
    original: HGDIOBJ,
    pixels: *mut c_void,
    size: (i32, i32),
    signature: Option<[i32; 5]>,
}

thread_local! {
    // Commands, window messages and resource destruction share the UI thread.
    static RELEASE_AT: Cell<Option<Instant>> = const { Cell::new(None) };
    static LAYER: RefCell<Option<Layer>> = const { RefCell::new(None) };
}

impl Drop for Layer {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.dc, self.original);
            DeleteObject(self.bitmap);
            DeleteDC(self.dc);
            DestroyWindow(self.hwnd);
        }
    }
}

impl Layer {
    fn allocate(width: i32, height: i32) -> Result<Self, &'static str> {
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height,
                biPlanes: 1, biBitCount: 32, biCompression: BI_RGB, ..Default::default()
            }, ..Default::default()
        };
        unsafe {
            let dc = CreateCompatibleDC(null_mut());
            if dc.is_null() {return Err("无法创建阴影绘图上下文");}
            let mut pixels = null_mut();
            let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut pixels, null_mut(), 0);
            if bitmap.is_null() || pixels.is_null() {
                if !bitmap.is_null() {DeleteObject(bitmap);}
                DeleteDC(dc);
                return Err("无法分配阴影像素");
            }
            let original = SelectObject(dc,bitmap);
            if original.is_null() || original as isize == -1 {
                DeleteObject(bitmap);
                DeleteDC(dc);
                return Err("无法选入阴影位图");
            }
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
                windows_sys::w!("STATIC"), windows_sys::w!("YunQi Notch Shadow"), WS_POPUP,
                0,0,width,height,null_mut(),null_mut(),null_mut(),null()
            );
            if hwnd.is_null() {
                SelectObject(dc,original);
                DeleteObject(bitmap);
                DeleteDC(dc);
                return Err("无法创建阴影窗口");
            }
            Ok(Self {hwnd,dc,bitmap,original,pixels,size:(width,height),signature:None})
        }
    }

    fn show(&mut self, anchor: HWND, position: POINT, spec: ShadowSpec, dpi: u32) -> Result<(), &'static str> {
        let (width,height) = self.size;
        let signature = [(spec.width*spec.scale).round() as i32,(spec.height*spec.scale).round() as i32,
            (spec.radius*spec.scale).round() as i32,(spec.alpha*255.0).round() as i32, dpi as i32];
        if self.signature != Some(signature) {
            let count=spec.canvas_width.checked_mul(spec.canvas_height).ok_or("阴影过大")?;
            let pixels=unsafe {std::slice::from_raw_parts_mut(self.pixels.cast::<u32>(),count)};
            render(pixels,&spec)?;
            let blend=BLENDFUNCTION {BlendOp:AC_SRC_OVER as u8,BlendFlags:0,SourceConstantAlpha:255,AlphaFormat:AC_SRC_ALPHA as u8};
            let size=SIZE {cx:width,cy:height};
            if unsafe { UpdateLayeredWindow(self.hwnd,null_mut(),&position,&size,self.dc,&POINT::default(),0,&blend,ULW_ALPHA) } == 0 {
                return Err("无法合成阴影");
            }
            self.signature=Some(signature);
        }
        // Position also changes on same-DPI monitor moves with an unchanged raster.
        if unsafe {SetWindowPos(self.hwnd, anchor, position.x,position.y,0,0,SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW)} == 0 {
            return Err("无法定位阴影");
        }
        Ok(())
    }
}

fn hide_for_idle(hwnd: HWND) {
    LAYER.with_borrow(|layer| {
        if let Some(layer)=layer {
            if unsafe {IsWindowVisible(layer.hwnd)} != 0 {
                unsafe {ShowWindow(layer.hwnd, SW_HIDE);}
            }
        }
    });
    if RELEASE_AT.get().is_none() && LAYER.with_borrow(Option::is_some) {
        if unsafe { SetTimer(hwnd, TIMER, IDLE.as_millis() as u32, None) } == 0 {
            close(hwnd);
        } else {
            RELEASE_AT.set(Some(Instant::now() + IDLE));
        }
    }
}

fn cancel_release(hwnd: HWND) {
    if RELEASE_AT.take().is_some() {
        unsafe { KillTimer(hwnd, TIMER); }
    }
}

pub(super) fn close(hwnd: HWND) {
    cancel_release(hwnd);
    drop(LAYER.take());
}

pub(super) fn release_if_idle(hwnd: HWND) {
    // A timer message queued before a reversal must not close a reused layer.
    if RELEASE_AT.get().is_some_and(|deadline| Instant::now() >= deadline) {
        close(hwnd);
    }
}

pub(super) fn draw(hwnd: HWND, width: f64, height: f64, radius: f64, alpha: f64) -> Result<(), &'static str> {
    if unsafe {IsWindowVisible(hwnd)==0 || IsIconic(hwnd)!=0} {
        close(hwnd);
        return Ok(());
    }
    if alpha <= 0.001 {
        hide_for_idle(hwnd);
        return Ok(());
    }
    cancel_release(hwnd);
    let mut bounds=RECT::default();
    let dpi=unsafe {GetDpiForWindow(hwnd)};
    if dpi==0 || unsafe {GetWindowRect(hwnd,&mut bounds)}==0 {return Err("无法定位刘海阴影");}
    let scale=f64::from(dpi)/96.0;
    let margin=(MARGIN*scale).ceil() as i32;
    let bw=bounds.right-bounds.left+2*margin;
    let bh=bounds.bottom-bounds.top+margin;
    if bw<=0 || bh<=0 || i64::from(bw)*i64::from(bh)>16_777_216 {return Err("阴影尺寸无效");}
    let position = POINT{x:bounds.left-margin,y:bounds.top};
    LAYER.with_borrow_mut(|layer| {
        if layer.as_ref().map(|l|l.size)!=Some((bw,bh)) {
            *layer=Some(Layer::allocate(bw,bh)?);
        }
        let spec=ShadowSpec {canvas_width:bw as usize,canvas_height:bh as usize,scale,width,height,radius,top:0.0,alpha};
        layer.as_mut().unwrap().show(hwnd,position,spec,dpi)
    })
}
