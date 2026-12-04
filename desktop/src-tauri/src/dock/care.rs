//! Owner-thread scheduling for the existing, non-activating notch surface.
use serde::Serialize;
use std::{
    cell::RefCell,
    mem::size_of,
    rc::Rc,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    System::SystemInformation::GetTickCount,
    UI::{
        HiDpi::GetDpiForWindow,
        Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
        Shell::{SHQueryUserNotificationState, QUNS_ACCEPTS_NOTIFICATIONS},
        WindowsAndMessaging::{
            GetCursorPos, GetWindowRect, IsIconic, IsWindowVisible, KillTimer, SetTimer,
        },
    },
};

pub(super) const TIMER: usize = 0x5954;
const POLL_MS: u32 = 15_000;
const WATCH_MS: u32 = 1000;
const IDLE_MS: u32 = 3000;
const CARE_WIDTH_WITH_EARS: i32 = 386;
const CARE_HEIGHT: i32 = 36;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Signal {
    Ready,
    Cancel,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    slot_id: String,
    local_time: String,
}

#[derive(Default)]
struct Schedule {
    enabled_hour: String,
    claimed_hour: String,
}

impl Schedule {
    fn enable(&mut self, local_time: &str) {
        self.enabled_hour = local_time.get(..13).unwrap_or_default().to_owned();
    }

    fn available<'a>(&self, local_time: &'a str) -> Option<&'a str> {
        let slot = local_time.get(..13)?;
        let hour: u8 = local_time.get(11..13)?.parse().ok()?;
        let minute: u8 = local_time.get(14..16)?.parse().ok()?;
        // Only the first few minutes of each odd hour are eligible. An hour
        // key includes the Beijing date, so midnight never creates a second 子时.
        (hour < 24
            && hour % 2 == 1
            && (2..8).contains(&minute)
            && slot > self.enabled_hour.as_str()
            && slot > self.claimed_hour.as_str())
        .then_some(slot)
    }

    fn claim(&mut self, local_time: String) -> Option<Offer> {
        self.claimed_hour = self.available(&local_time)?.to_owned();
        Some(Offer {
            slot_id: self.claimed_hour.clone(),
            local_time,
        })
    }
}

struct Care {
    schedule: Schedule,
    notify: Rc<dyn Fn(Signal)>,
    claimed_at: Option<Instant>,
}

thread_local! {
    static CARE: RefCell<Option<Care>> = const { RefCell::new(None) };
}

fn local_time() -> Option<String> {
    // The isolated Windows geometry harness can advance only this clock.
    #[cfg(feature = "notch-care-verification")]
    if let Some(path) = std::env::var_os("YUNQI_TEST_CARE_CLOCK") {
        let epoch = std::fs::read_to_string(path).ok()?.trim().parse().ok()?;
        return Some(yunqi_core::calendar::clock_local_time(epoch));
    }
    Some(yunqi_core::calendar::clock_local_time(
        yunqi_core::clock_ms(),
    ))
}

pub fn start(hwnd: HWND, notify: impl Fn(Signal) + 'static) {
    CARE.replace(Some(Care {
        schedule: Schedule::default(),
        notify: Rc::new(notify),
        claimed_at: None,
    }));
    preference_changed(hwnd, super::notch_care_enabled());
}

pub(super) fn preference_changed(hwnd: HWND, enabled: bool) {
    if enabled {
        if let Some(now) = local_time() {
            CARE.with_borrow_mut(|care| {
                if let Some(care) = care {
                    care.schedule.enable(&now);
                }
            });
            unsafe { SetTimer(hwnd, TIMER, POLL_MS, None) };
        }
    } else {
        dismiss(hwnd);
        unsafe { KillTimer(hwnd, TIMER) };
    }
}

fn notify(signal: Signal) {
    let callback = CARE.with_borrow(|care| care.as_ref().map(|care| Rc::clone(&care.notify)));
    if let Some(callback) = callback {
        callback(signal);
    }
}

pub(super) fn settled_compact(hwnd: HWND) -> bool {
    let was_active = CARE.with_borrow_mut(|care| {
        care.as_mut()
            .is_some_and(|care| care.claimed_at.take().is_some())
    });
    if was_active && super::notch_care_enabled() {
        unsafe { SetTimer(hwnd, TIMER, POLL_MS, None) };
    }
    was_active
}

pub(super) fn dismiss(hwnd: HWND) {
    if settled_compact(hwnd) {
        notify(Signal::Cancel);
    }
}

pub(super) fn stop(hwnd: HWND) {
    unsafe { KillTimer(hwnd, TIMER) };
    CARE.take();
}

fn window_visible(hwnd: HWND) -> bool {
    super::collapsed() && unsafe { IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 }
}

fn idle_notch(hwnd: HWND) -> bool {
    window_visible(hwnd)
        && !super::LAYOUT.get()
        && !super::REFLOW_PENDING.get()
        && super::NOTCH.with_borrow(|frame| {
            frame
                .as_ref()
                .is_some_and(super::NotchFrame::is_idle_compact)
        })
}

fn desktop_allows_notice() -> bool {
    let mut state = 0;
    unsafe { SHQueryUserNotificationState(&mut state) == 0 && state == QUNS_ACCEPTS_NOTIFICATIONS }
}

fn idle_elapsed(now: u32, last: u32) -> bool {
    let elapsed = now.wrapping_sub(last);
    (IDLE_MS..i32::MAX as u32).contains(&elapsed)
}

fn input_is_idle() -> bool {
    let mut info = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    unsafe { GetLastInputInfo(&mut info) != 0 && idle_elapsed(GetTickCount(), info.dwTime) }
}

fn pointer_outside_care(hwnd: HWND) -> bool {
    let mut bounds = RECT::default();
    let mut pointer = POINT::default();
    let dpi = unsafe { GetDpiForWindow(hwnd) };
    if dpi == 0
        || unsafe { GetWindowRect(hwnd, &mut bounds) == 0 || GetCursorPos(&mut pointer) == 0 }
    {
        return false;
    }
    let pixels = |dip| (dip * dpi as i32 + 95) / 96;
    // Reserve the widest visible row and the same two-physical-pixel fringe.
    let width = (pixels(CARE_WIDTH_WITH_EARS) + 4).min(bounds.right - bounds.left);
    let left = bounds.left + (bounds.right - bounds.left - width) / 2;
    pointer.x < left
        || pointer.x >= left + width
        || pointer.y < bounds.top
        || pointer.y >= bounds.top + pixels(CARE_HEIGHT) + 2
}

fn can_offer(hwnd: HWND, now: &str) -> bool {
    CARE.with_borrow(|care| {
        care.as_ref()
            .is_some_and(|care| care.claimed_at.is_none() && care.schedule.available(now).is_some())
    }) && desktop_allows_notice()
        && input_is_idle()
        && pointer_outside_care(hwnd)
}

pub(super) fn tick(hwnd: HWND) {
    if !super::notch_care_enabled() {
        return;
    }
    let active = CARE.with_borrow(|care| care.as_ref().and_then(|care| care.claimed_at));
    if let Some(claimed) = active {
        if !window_visible(hwnd)
            || !desktop_allows_notice()
            || (claimed.elapsed() >= Duration::from_secs(4) && idle_notch(hwnd))
        {
            dismiss(hwnd);
        }
    } else if idle_notch(hwnd) && local_time().is_some_and(|now| can_offer(hwnd, &now)) {
        notify(Signal::Ready);
    }
}

pub fn claim(hwnd: HWND) -> Option<Offer> {
    if !super::notch_care_enabled() || !idle_notch(hwnd) {
        return None;
    }
    let now = local_time()?;
    if !can_offer(hwnd, &now) || unsafe { SetTimer(hwnd, TIMER, WATCH_MS, None) } == 0 {
        return None;
    }
    CARE.with_borrow_mut(|care| {
        let care = care.as_mut()?;
        let offer = care.schedule.claim(now)?;
        care.claimed_at = Some(Instant::now());
        Some(offer)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_begin_at_minute_two_and_end_at_minute_eight_for_all_twelve_hours() {
        let mut schedule = Schedule::default();
        schedule.enable("2026-12-03T23:00:00+08:00");
        for hour in (1..24).step_by(2) {
            for (minute, expected) in [
                ("01:59.999", false),
                ("02:00", true),
                ("07:59.999", true),
                ("08:00", false),
            ] {
                let time = format!("2026-12-04T{hour:02}:{minute}+08:00");
                assert_eq!(schedule.available(&time).is_some(), expected, "{time}");
            }
        }
        assert!(schedule.available("2026-12-05T00:03:00+08:00").is_none());
    }

    #[test]
    fn restarting_and_reenabling_wait_for_the_next_shichen() {
        let mut schedule = Schedule::default();
        schedule.enable("2026-12-04T11:03:00+08:00");
        assert!(schedule.claim("2026-12-04T11:04:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-04T13:03:00+08:00".into()).is_some());
        schedule.enable("2026-12-04T15:01:00+08:00");
        assert!(schedule.claim("2026-12-04T15:03:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-04T17:03:00+08:00".into()).is_some());
    }

    #[test]
    fn a_slot_is_claimed_once_even_after_crossing_midnight_and_rolling_back() {
        let mut schedule = Schedule::default();
        schedule.enable("2026-12-04T21:03:00+08:00");
        let offer = schedule.claim("2026-12-04T23:03:00+08:00".into()).unwrap();
        assert_eq!(offer.slot_id, "2026-12-04T23");
        assert!(schedule.claim("2026-12-04T23:04:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-05T01:03:00+08:00".into()).is_some());
        assert!(schedule.claim(offer.local_time).is_none());
    }

    #[test]
    fn idle_threshold_handles_windows_tick_wrap_without_accepting_future_ticks() {
        assert!(!idle_elapsed(4000, 1001));
        assert!(idle_elapsed(4000, 1000));
        assert!(idle_elapsed(1000, u32::MAX - 1999));
        assert!(!idle_elapsed(1000, 1001));
    }
}
