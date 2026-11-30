//! A compositor layer below the interactive notch. Its transparent pixels and
//! its visible penumbra both pass input through to the application underneath.
use super::shadow_raster::{render, ShadowSpec};
use std::{cell::RefCell, ffi::c_void, mem::size_of, ptr::{null, null_mut}};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT, SIZE},
    Graphics::Gdi::*,
    UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
};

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

pub(super) fn hide() {
    LAYER.with_borrow(|layer| {
        if let Some(layer)=layer {
            if unsafe {IsWindowVisible(layer.hwnd)} != 0 {
                unsafe {ShowWindow(layer.hwnd, SW_HIDE);}
            }
        }
    });
}

pub(super) fn close() {
    drop(LAYER.take());
}

pub(super) fn draw(hwnd: HWND, width: f64, height: f64, radius: f64, alpha: f64) -> Result<(), &'static str> {
    if alpha <= 0.001 || unsafe {IsWindowVisible(hwnd)==0 || IsIconic(hwnd)!=0} {
        hide();
        return Ok(());
    }
    let mut bounds=RECT::default();
    let dpi=unsafe {GetDpiForWindow(hwnd)};
    if dpi==0 || unsafe {GetWindowRect(hwnd,&mut bounds)}==0 {return Err("无法定位刘海阴影");}
    let scale=f64::from(dpi)/96.0;
    let margin=(48.0*scale).ceil() as i32;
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
