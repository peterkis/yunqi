//! Owner-thread scheduling for the existing, non-activating notch surface.
use serde::Serialize;
use std::{
    cell::RefCell,
    collections::HashSet,
    mem::size_of,
    rc::Rc,
    sync::atomic::{AtomicUsize, Ordering},
    time::{Duration, Instant, SystemTime},
};
#[cfg(any(test, feature = "notch-care-verification"))]
use std::time::UNIX_EPOCH;
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    System::SystemInformation::GetTickCount,
    UI::{
        HiDpi::GetDpiForWindow,
        Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
        Shell::{SHQueryUserNotificationState, QUNS_ACCEPTS_NOTIFICATIONS},
        WindowsAndMessaging::{
            GetCursorPos, GetWindowRect, IsIconic, IsWindowVisible, KillTimer, PostMessageW,
            SetTimer, WM_APP,
        },
    },
};

pub(super) const TIMER: usize = 0x5954;
pub(super) const CLOCK_RECHECK_TIMER: usize = 0x5955;
pub(super) const RETRY_POLL: u32 = WM_APP + 403;
const POLL_MS: u32 = 15_000;
const WALL_CLOCK_RESOLUTION: Duration = Duration::from_millis(1);
const SLEW_RATE_DENOMINATOR: u32 = 300; // 50 ms per 15 s
const CLOCK_RECHECK_MS: u32 = 100;
// The notification can arrive after the next regular poll has updated the clock sample.
const CLOCK_EVIDENCE_AGE: Duration = Duration::from_millis(2 * POLL_MS as u64);
#[cfg(not(test))]
const RETRY_DELAY: Duration = Duration::from_millis(POLL_MS as u64);
#[cfg(test)]
const RETRY_DELAY: Duration = Duration::from_millis(50);
const WATCH_MS: u32 = 1000;
const IDLE_MS: u32 = 3000;
const CARE_WIDTH_WITH_EARS: i32 = 386;
const CARE_HEIGHT: i32 = 36;
static NEXT_RETRY: AtomicUsize = AtomicUsize::new(1);

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Signal {
    Ready,
    Cancel,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    slot_id: String,
    local_time: String,
}

/// Read-only owner-thread evidence for the isolated Windows acceptance harness.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    process_id: u32,
    clock_source: Option<ClockSource>,
    enabled_hour: Option<String>,
    claimed: bool,
    active_claim: Option<Offer>,
    current_slot: Option<SlotSnapshot>,
    frame: Option<super::NotchFrame>,
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum ClockSource {
    System,
    File,
}

#[derive(Serialize)]
struct SlotSnapshot {
    id: String,
    claimed: bool,
}

pub fn snapshot() -> Snapshot {
    let clock = clock_sample();
    let now = clock.as_ref().map(ClockSample::local_time);
    let (enabled_hour, active_claim, current_slot) = CARE.with_borrow(|care| {
        care.as_ref().map_or((None, None, None), |care| {
            let enabled = super::notch_care_enabled() && !care.schedule.enabled_hour.is_empty();
            let current_slot =
                now.as_deref()
                    .and_then(|now| now.get(..13))
                    .map(|id| SlotSnapshot {
                        id: id.to_owned(),
                        claimed: care.schedule.claimed_hours.contains(id),
                    });
            (
                enabled.then(|| care.schedule.enabled_hour.clone()),
                care.active_claim.as_ref().map(|claim| claim.offer.clone()),
                current_slot,
            )
        })
    });
    Snapshot {
        process_id: std::process::id(),
        clock_source: clock.as_ref().map(ClockSample::source),
        enabled_hour,
        claimed: active_claim.is_some(),
        active_claim,
        current_slot,
        // NOTCH changes only after accepts() and successful native installation.
        frame: super::NOTCH.with_borrow(Clone::clone),
    }
}

#[derive(Default)]
struct Schedule {
    enabled_hour: String,
    observed_time: String,
    claimed_hours: HashSet<String>,
}

impl Schedule {
    fn enable(&mut self, local_time: &str) {
        self.enabled_hour = local_time.get(..13).unwrap_or_default().to_owned();
        local_time.clone_into(&mut self.observed_time);
    }

    fn observe(&mut self, local_time: &str) {
        if local_time < self.observed_time.as_str() {
            // A corrected wall clock starts a new waiting period, as enabling
            // does: do not backfill the current shichen or forget real claims.
            self.enable(local_time);
        } else {
            local_time.clone_into(&mut self.observed_time);
        }
    }

    fn eligible_slot<'a>(&mut self, local_time: &'a str) -> Option<&'a str> {
        if self.enabled_hour.is_empty() {
            return None;
        }
        let slot = local_time.get(..13)?;
        let hour: u8 = local_time.get(11..13)?.parse().ok()?;
        let minute: u8 = local_time.get(14..16)?.parse().ok()?;
        self.observe(local_time);
        // Only the first few minutes of each odd hour are eligible. An hour
        // key includes the Beijing date, so midnight never creates a second 子时.
        (hour < 24 && hour % 2 == 1 && (2..8).contains(&minute) && slot > self.enabled_hour.as_str())
            .then_some(slot)
    }

    fn available<'a>(&mut self, local_time: &'a str) -> Option<&'a str> {
        self.eligible_slot(local_time)
            .filter(|slot| !self.claimed_hours.contains(*slot))
    }

    fn claim(&mut self, local_time: String) -> Option<Offer> {
        let slot_id = self.available(&local_time)?.to_owned();
        self.claimed_hours.insert(slot_id.clone());
        Some(Offer {
            slot_id,
            local_time,
        })
    }
}

struct Care {
    schedule: Schedule,
    notify: Rc<dyn Fn(Signal)>,
    report_polling: Rc<dyn Fn(bool)>,
    poll_retry: Option<PollRetry>,
    active_claim: Option<ActiveClaim>,
    latest_clock: Option<ClockSample>,
    observed_slew: Option<ObservedSlew>,
    pending_clock_step: Option<PendingClockStep>,
}

struct ActiveClaim {
    offer: Offer,
    claimed_at: Instant,
}

#[derive(Clone, Copy)]
enum ClockObservation {
    Routine,
    TimeChange,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ClockAdjustment {
    Backward,
    Forward,
}

#[derive(Clone, Copy)]
enum ClockTolerance {
    Resolution,
    AllowSlew,
}

impl ClockTolerance {
    fn over(self, elapsed: Duration) -> Duration {
        match self {
            Self::Resolution => WALL_CLOCK_RESOLUTION,
            // A clock may gain or lose 50 ms per 15 s, plus measurement resolution.
            Self::AllowSlew => WALL_CLOCK_RESOLUTION.saturating_add(elapsed / SLEW_RATE_DENOMINATOR),
        }
    }
}

#[derive(Clone, Copy)]
struct PendingClockStep {
    before: ClockSample,
    last_observed_at: Instant,
}

impl PendingClockStep {
    fn has_recent_evidence(&self, clock: &ClockSample) -> bool {
        clock.monotonic_read.is_some_and(|(_, end)| {
            end.saturating_duration_since(self.last_observed_at) < CLOCK_EVIDENCE_AGE
        })
    }
}

impl Care {
    fn observe_clock(
        &mut self,
        clock: ClockSample,
        local_time: &str,
        observation: ClockObservation,
    ) -> bool {
        if self.schedule.enabled_hour.is_empty() {
            return false;
        }
        let recent = self
            .pending_clock_step
            .filter(|step| step.has_recent_evidence(&clock));
        let latest = |tolerance| {
            self.latest_clock
                .as_ref()
                .and_then(|previous| clock.adjustment_since(previous, tolerance))
        };
        let measured = latest(ClockTolerance::Resolution);
        // A series of tiny losses can exceed the permitted rate in aggregate
        // even when no single short recheck resolves the change.
        let step = latest(ClockTolerance::AllowSlew).or_else(|| {
            let origin = &self.observed_slew.as_ref()?.origin;
            clock.adjustment_since(origin, ClockTolerance::AllowSlew)
        });
        let rolled_back = match (step, observation, recent) {
            (Some(direction), _, _) => direction == ClockAdjustment::Backward,
            (None, ClockObservation::Routine, _) => false,
            (None, ClockObservation::TimeChange, None) => measured == Some(ClockAdjustment::Backward),
            (None, ClockObservation::TimeChange, Some(pending)) => {
                // The notification confirms the observed lag unless the clock
                // subsequently gained more than normal slew can account for.
                clock.adjustment_since(&pending.before, ClockTolerance::AllowSlew)
                    != Some(ClockAdjustment::Forward)
            }
        };
        self.pending_clock_step = recent;
        if step.is_some() || matches!(observation, ClockObservation::TimeChange) {
            self.pending_clock_step = None;
            self.observed_slew = None;
        } else if let (Some(previous), Some((_, last_observed_at))) =
            (self.latest_clock, clock.monotonic_read)
        {
            let continuing_slew = self
                .observed_slew
                .as_mut()
                .is_some_and(|slew| slew.observe(previous, clock));
            if measured == Some(ClockAdjustment::Backward) && !continuing_slew {
                // Learn the pace after the suspect sample. The step itself
                // cannot establish a slow rate or release its own hold.
                self.observed_slew.get_or_insert_with(|| ObservedSlew::new(clock));
                self.pending_clock_step = Some(PendingClockStep {
                    before: recent.map_or(previous, |pending| pending.before),
                    last_observed_at,
                });
            }
        }
        if rolled_back {
            self.schedule.enable(local_time);
        } else {
            self.schedule.observe(local_time);
        }
        self.latest_clock = Some(clock);
        rolled_back
    }

    fn claim_offer(&mut self, local_time: String) -> Option<Offer> {
        let offer = self.schedule.claim(local_time)?;
        self.active_claim = Some(ActiveClaim {
            offer: offer.clone(),
            claimed_at: Instant::now(),
        });
        Some(offer)
    }
}

struct PollRetry {
    id: usize,
    task: tauri::async_runtime::JoinHandle<()>,
}

impl Drop for PollRetry {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Clone, Copy)]
struct ClockSample {
    wall: SystemTime,
    monotonic_read: Option<(Instant, Instant)>,
}

/// Feasible steady rates since the last change, in wall nanoseconds per
/// monotonic second. This history outlives the wait for a clock notification.
struct ObservedSlew {
    origin: ClockSample,
    min_rate: u128,
    max_rate: u128,
}

impl ObservedSlew {
    const NOMINAL_RATE: u128 = Duration::from_secs(1).as_nanos();

    fn new(origin: ClockSample) -> Self {
        let allowance = Self::NOMINAL_RATE.div_ceil(SLEW_RATE_DENOMINATOR.into());
        Self {
            origin,
            min_rate: Self::NOMINAL_RATE - allowance,
            max_rate: Self::NOMINAL_RATE + allowance,
        }
    }

    fn observe(&mut self, previous: ClockSample, now: ClockSample) -> bool {
        let was_slow = self.max_rate < Self::NOMINAL_RATE;
        // The accumulated interval reveals slow slew even when each short
        // read is within clock resolution. The latest interval exposes a new
        // step that averaging from the origin alone could hide.
        for baseline in [self.origin, previous] {
            let (Some((shortest, longest)), Ok(wall)) = (
                now.monotonic_elapsed_since(&baseline),
                now.wall.duration_since(baseline.wall),
            ) else {
                continue;
            };
            if !longest.is_zero() {
                let lower = wall.saturating_sub(WALL_CLOCK_RESOLUTION).as_nanos() * Self::NOMINAL_RATE;
                self.min_rate = self.min_rate.max(lower / longest.as_nanos());
            }
            if !shortest.is_zero() {
                let upper = wall.saturating_add(WALL_CLOCK_RESOLUTION).as_nanos() * Self::NOMINAL_RATE;
                self.max_rate = self.max_rate.min(upper.div_ceil(shortest.as_nanos()));
            }
        }
        if self.min_rate > self.max_rate {
            *self = Self::new(now);
            return false;
        }
        was_slow
    }
}

impl ClockSample {
    fn local_time(&self) -> String {
        yunqi_core::calendar::clock_local_time(yunqi_core::epoch_milliseconds(self.wall))
    }

    fn source(&self) -> ClockSource {
        if self.monotonic_read.is_some() {
            ClockSource::System
        } else {
            ClockSource::File
        }
    }

    fn monotonic_elapsed_since(&self, previous: &Self) -> Option<(Duration, Duration)> {
        let ((started, finished), (previous_started, previous_finished)) =
            self.monotonic_read.zip(previous.monotonic_read)?;
        // The wall reads may fall anywhere within their monotonic brackets.
        Some((
            started.saturating_duration_since(previous_finished),
            finished.saturating_duration_since(previous_started),
        ))
    }

    fn adjustment_since(&self, previous: &Self, tolerance: ClockTolerance) -> Option<ClockAdjustment> {
        // Truncating the wall reads to milliseconds here can turn a gradual
        // slew into a series of apparent steps when timer delivery jitters.
        let Ok(wall_elapsed) = self.wall.duration_since(previous.wall) else {
            return Some(ClockAdjustment::Backward);
        };
        let (shortest_elapsed, longest_elapsed) = self.monotonic_elapsed_since(previous)?;
        if wall_elapsed.saturating_add(tolerance.over(shortest_elapsed)) < shortest_elapsed {
            return Some(ClockAdjustment::Backward);
        }
        (wall_elapsed > longest_elapsed.saturating_add(tolerance.over(longest_elapsed)))
            .then_some(ClockAdjustment::Forward)
    }
}

thread_local! {
    static CARE: RefCell<Option<Care>> = const { RefCell::new(None) };
    #[cfg(test)]
    static TEST_CLOCK: std::cell::Cell<Option<ClockSample>> = const { std::cell::Cell::new(None) };
    // The injected clock tests must not depend on the physical desktop's input state.
    #[cfg(test)]
    static TEST_IDLE_DESKTOP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    #[cfg(test)]
    static FAIL_NEXT_POLL_TIMER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn set_poll_timer(hwnd: HWND) -> bool {
    #[cfg(test)]
    if FAIL_NEXT_POLL_TIMER.replace(false) {
        return false;
    }
    unsafe { SetTimer(hwnd, TIMER, POLL_MS, None) != 0 }
}

#[cfg(any(test, feature = "notch-care-verification"))]
fn wall_from_epoch_ms(ms: i64) -> Option<SystemTime> {
    let elapsed = Duration::from_millis(ms.unsigned_abs());
    if ms < 0 {
        UNIX_EPOCH.checked_sub(elapsed)
    } else {
        UNIX_EPOCH.checked_add(elapsed)
    }
}

fn clock_sample() -> Option<ClockSample> {
    #[cfg(test)]
    if let Some(sample) = TEST_CLOCK.get() {
        return Some(sample);
    }
    // The isolated geometry harness sets a wall clock that may stay frozen.
    // A backwards file value still resets the slot, independent of real time.
    #[cfg(feature = "notch-care-verification")]
    if let Some(path) = std::env::var_os("YUNQI_TEST_CARE_CLOCK") {
        let wall_ms = std::fs::read_to_string(path).ok()?.trim().parse().ok()?;
        return Some(ClockSample {
            wall: wall_from_epoch_ms(wall_ms)?,
            monotonic_read: None,
        });
    }
    let started = Instant::now();
    let wall = SystemTime::now();
    Some(ClockSample {
        wall,
        monotonic_read: Some((started, Instant::now())),
    })
}

pub fn start(
    hwnd: HWND,
    notify: impl Fn(Signal) + 'static,
    report_polling: impl Fn(bool) + 'static,
) {
    CARE.replace(Some(Care {
        schedule: Schedule::default(),
        notify: Rc::new(notify),
        report_polling: Rc::new(report_polling),
        poll_retry: None,
        active_claim: None,
        latest_clock: None,
        observed_slew: None,
        pending_clock_step: None,
    }));
    preference_changed(hwnd, super::notch_care_enabled());
}

pub(super) fn preference_changed(hwnd: HWND, enabled: bool) {
    if enabled {
        arm_polling(hwnd);
    } else {
        dismiss(hwnd);
        clear_polling(hwnd, false);
    }
}

fn arm_polling(hwnd: HWND) {
    let clock = if set_poll_timer(hwnd) {
        clock_sample()
    } else {
        None
    };
    let Some(clock) = clock else {
        clear_polling(hwnd, true);
        return;
    };
    let now = clock.local_time();
    CARE.with_borrow_mut(|care| {
        if let Some(care) = care {
            care.poll_retry = None;
            care.latest_clock = Some(clock);
            care.observed_slew = None;
            care.pending_clock_step = None;
            care.schedule.enable(&now);
        }
    });
    report_polling(true);
}

fn clear_polling(hwnd: HWND, retry: bool) {
    unsafe {
        KillTimer(hwnd, TIMER);
        KillTimer(hwnd, CLOCK_RECHECK_TIMER);
    }
    CARE.with_borrow_mut(|care| {
        if let Some(care) = care {
            care.schedule.enabled_hour.clear();
            care.schedule.observed_time.clear();
            care.latest_clock = None;
            care.observed_slew = None;
            care.pending_clock_step = None;
            if retry {
                care.poll_retry.get_or_insert_with(|| queue_poll_retry(hwnd));
            } else {
                care.poll_retry = None;
            }
        }
    });
    report_polling(false);
}

fn report_polling(ready: bool) {
    let callback = CARE.with_borrow(|care| care.as_ref().map(|care| Rc::clone(&care.report_polling)));
    if let Some(callback) = callback {
        callback(ready);
    }
}

fn queue_poll_retry(hwnd: HWND) -> PollRetry {
    let id = NEXT_RETRY.fetch_add(1, Ordering::Relaxed);
    let window = hwnd as usize;
    // Retry without relying on SetTimer. The HWND owner still registers it.
    let task = tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(RETRY_DELAY).await;
            if unsafe { PostMessageW(window as HWND, RETRY_POLL, id, 0) } != 0 {
                break;
            }
        }
    });
    PollRetry { id, task }
}

pub(super) fn retry_polling(hwnd: HWND, id: usize) {
    let retry = CARE.with_borrow_mut(|care| {
        let care = care.as_mut()?;
        if care.poll_retry.as_ref()?.id == id {
            care.poll_retry.take()
        } else {
            None
        }
    });
    if retry.is_some() && super::notch_care_enabled() {
        arm_polling(hwnd);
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
            .is_some_and(|care| care.active_claim.take().is_some())
    });
    if was_active && super::notch_care_enabled() && !set_poll_timer(hwnd) {
        clear_polling(hwnd, true);
    }
    was_active
}

pub(super) fn dismiss(hwnd: HWND) {
    if settled_compact(hwnd) {
        notify(Signal::Cancel);
    }
}

pub(super) fn clock_changed(hwnd: HWND) {
    let keep_claim = clock_sample().is_some_and(|clock| {
        let now = clock.local_time();
        CARE.with_borrow_mut(|care| {
            let Some(care) = care else {
                return false;
            };
            let rolled_back = care.observe_clock(clock, &now, ClockObservation::TimeChange);
            let Some(claim) = &care.active_claim else {
                return false;
            };
            // A poll may already have observed the forward correction and offered this slot.
            !rolled_back && care.schedule.eligible_slot(&now) == Some(claim.offer.slot_id.as_str())
        })
    });
    if !keep_claim {
        dismiss(hwnd);
    }
}

pub(super) fn stop(hwnd: HWND) {
    unsafe {
        KillTimer(hwnd, TIMER);
        KillTimer(hwnd, CLOCK_RECHECK_TIMER);
    }
    CARE.take();
}

fn window_visible(hwnd: HWND) -> bool {
    super::collapsed() && unsafe { IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 }
}

fn idle_notch(hwnd: HWND) -> bool {
    #[cfg(test)]
    if TEST_IDLE_DESKTOP.get() {
        return true;
    }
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
    let available = CARE.with_borrow_mut(|care| {
        let Some(care) = care else {
            return false;
        };
        if care.active_claim.is_some() || care.schedule.available(now).is_none() {
            return false;
        }
        // A recheck can resolve the direction early. Until the evidence clears,
        // neither a Ready signal nor a direct claim may publish this reminder.
        if care.pending_clock_step.is_some() {
            unsafe { SetTimer(hwnd, CLOCK_RECHECK_TIMER, CLOCK_RECHECK_MS, None) };
            return false;
        }
        true
    });
    #[cfg(test)]
    if TEST_IDLE_DESKTOP.get() {
        return available;
    }
    available && desktop_allows_notice() && input_is_idle() && pointer_outside_care(hwnd)
}

pub(super) fn tick(hwnd: HWND) {
    if !super::notch_care_enabled() {
        return;
    }
    let clock = clock_sample();
    let now = clock.as_ref().map(ClockSample::local_time);
    let Some((rolled_back, active)) = CARE.with_borrow_mut(|care| {
        let care = care.as_mut()?;
        // Observe while expanded, busy or hidden too, so clock correction is
        // not deferred until a later eligible window happens to become idle.
        let rolled_back = clock.zip(now.as_deref()).is_some_and(|(clock, now)| {
            care.observe_clock(clock, now, ClockObservation::Routine)
        });
        Some((rolled_back, care.active_claim.as_ref().map(|claim| claim.claimed_at)))
    }) else {
        return;
    };
    if rolled_back {
        dismiss(hwnd);
        return;
    }
    if let Some(claimed) = active {
        if !window_visible(hwnd)
            || !desktop_allows_notice()
            || (claimed.elapsed() >= Duration::from_secs(4) && idle_notch(hwnd))
        {
            dismiss(hwnd);
        }
    } else if let Some(now) = now.as_deref() {
        if idle_notch(hwnd) && can_offer(hwnd, now) {
            notify(Signal::Ready);
        }
    }
}

pub(super) fn recheck_clock(hwnd: HWND) {
    unsafe { KillTimer(hwnd, CLOCK_RECHECK_TIMER) };
    tick(hwnd);
}

pub fn claim(hwnd: HWND) -> Option<Offer> {
    if !super::notch_care_enabled() || !idle_notch(hwnd) {
        return None;
    }
    let clock = clock_sample()?;
    let now = clock.local_time();
    let rolled_back = CARE.with_borrow_mut(|care| {
        let care = care.as_mut()?;
        Some(care.observe_clock(clock, &now, ClockObservation::Routine))
    })?;
    if rolled_back {
        dismiss(hwnd);
        return None;
    }
    if !can_offer(hwnd, &now) || unsafe { SetTimer(hwnd, TIMER, WATCH_MS, None) } == 0 {
        return None;
    }
    CARE.with_borrow_mut(|care| care.as_mut()?.claim_offer(now))
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::UI::{
        Shell::SetWindowSubclass,
        WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, SendMessageW,
            HWND_MESSAGE, MSG, PM_REMOVE, WM_TIMECHANGE, WM_TIMER,
        },
    };

    struct NativeSchedule(HWND);

    fn set_clock(now: &str, instant: Instant) {
        let time = yunqi_core::calendar::parse_datetime(now).unwrap();
        let wall_ms = yunqi_core::calendar::format_time(time)["epochMilliseconds"]
            .as_i64()
            .unwrap();
        TEST_CLOCK.set(Some(ClockSample {
            wall: wall_from_epoch_ms(wall_ms).unwrap(),
            monotonic_read: Some((instant, instant)),
        }));
    }

    fn set_elapsed_clock(wall: SystemTime, start: Instant, elapsed: Duration, lag: Duration) {
        let instant = start + elapsed;
        TEST_CLOCK.set(Some(ClockSample {
            wall: wall + (elapsed - lag),
            monotonic_read: Some((instant, instant)),
        }));
    }

    fn record_signals() -> Rc<RefCell<Vec<Signal>>> {
        let signals = Rc::new(RefCell::new(Vec::new()));
        let recorded = Rc::clone(&signals);
        CARE.with_borrow_mut(|care| {
            care.as_mut().unwrap().notify = Rc::new(move |signal| recorded.borrow_mut().push(signal));
        });
        signals
    }

    impl NativeSchedule {
        fn new(now: &str) -> Self {
            Self::with_canvas(now, false)
        }

        fn with_canvas(now: &str, canvas: bool) -> Self {
            Self::with_poll_report(now, canvas, |_| {})
        }

        fn with_poll_report(now: &str, canvas: bool, report: impl Fn(bool) + 'static) -> Self {
            set_clock(now, Instant::now());
            let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
            let hwnd = unsafe {
                CreateWindowExW(
                    0,
                    class.as_ptr(),
                    class.as_ptr(),
                    0,
                    0,
                    0,
                    if canvas { 416 } else { 0 },
                    if canvas { 184 } else { 0 },
                    if canvas { std::ptr::null_mut() } else { HWND_MESSAGE },
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null(),
                )
            };
            assert!(!hwnd.is_null(), "create isolated message-only window");
            let window = Self(hwnd);
            assert_ne!(
                unsafe { SetWindowSubclass(hwnd, Some(super::super::messages), 1, 0) },
                0,
                "install the real dock message handler"
            );
            start(hwnd, |_| {}, report);
            window
        }

        fn send(&self, now: &str, message: u32, timer: usize) {
            self.send_at(now, Instant::now(), message, timer);
        }

        fn send_at(&self, now: &str, instant: Instant, message: u32, timer: usize) {
            set_clock(now, instant);
            unsafe { SendMessageW(self.0, message, timer, 0) };
        }

        fn set_enabled(&self, enabled: bool) {
            super::super::CONFIG.with_borrow_mut(|(_, preferences)| {
                preferences.disable_notch_care = !enabled;
            });
            preference_changed(self.0, enabled);
        }

        fn dispatch_scheduled_retry(&self) {
            let mut message = MSG::default();
            let deadline = Instant::now() + Duration::from_secs(3);
            while unsafe {
                PeekMessageW(&mut message, self.0, RETRY_POLL, RETRY_POLL, PM_REMOVE)
            } == 0
            {
                assert!(Instant::now() < deadline, "retry was never posted to the HWND");
                std::thread::sleep(Duration::from_millis(5));
            }
            unsafe { DispatchMessageW(&message) };
        }
    }

    impl Drop for NativeSchedule {
        fn drop(&mut self) {
            let _ = super::super::notch::install(self.0, None, false);
            unsafe { DestroyWindow(self.0) };
            CARE.take();
            super::super::NOTCH.take();
            TEST_CLOCK.set(None);
            TEST_IDLE_DESKTOP.set(false);
            FAIL_NEXT_POLL_TIMER.set(false);
        }
    }

    #[test]
    fn a_failed_native_poll_registration_keeps_reenabled_care_unready() {
        let readiness = Rc::new(RefCell::new(Vec::new()));
        let observe = Rc::clone(&readiness);
        let window = NativeSchedule::with_poll_report("2026-12-05T12:58:00+08:00", false, move |ready| {
            observe.borrow_mut().push(ready);
        });
        assert!(snapshot().enabled_hour.is_some());
        window.set_enabled(false);
        FAIL_NEXT_POLL_TIMER.set(true);
        window.set_enabled(true);
        assert!(super::super::notch_care_enabled());
        assert!(!FAIL_NEXT_POLL_TIMER.get());
        assert!(snapshot().enabled_hour.is_none());
        assert_eq!(&*readiness.borrow(), &[true, false, false]);

        window.send("2026-12-05T11:02:08+08:00", WM_TIMECHANGE, 0);
        window.send("2026-12-05T11:02:09+08:00", WM_TIMER, TIMER);
        assert!(snapshot().enabled_hour.is_none());
        CARE.with_borrow_mut(|care| {
            let schedule = &mut care.as_mut().unwrap().schedule;
            assert!(schedule.claim("2026-12-05T13:02:00+08:00".into()).is_none());
        });

        FAIL_NEXT_POLL_TIMER.set(true);
        window.dispatch_scheduled_retry();
        assert!(snapshot().enabled_hour.is_none());
        assert_eq!(readiness.borrow().last(), Some(&false));
        set_clock("2026-12-05T13:00:01+08:00", Instant::now());
        window.dispatch_scheduled_retry();
        assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-05T13"));
        assert_eq!(readiness.borrow().last(), Some(&true));
        CARE.with_borrow_mut(|care| {
            let care = care.as_mut().unwrap();
            assert!(care.poll_retry.is_none());
            assert!(care.schedule.claim("2026-12-05T13:02:00+08:00".into()).is_none());
            assert!(care.schedule.claim("2026-12-05T15:02:00+08:00".into()).is_some());
        });
    }

    #[test]
    fn disabled_care_rejects_a_retry_message_from_its_previous_activation() {
        let window = NativeSchedule::new("2026-12-05T12:58:00+08:00");
        window.set_enabled(false);
        FAIL_NEXT_POLL_TIMER.set(true);
        window.set_enabled(true);
        let stale = CARE.with_borrow(|care| care.as_ref().unwrap().poll_retry.as_ref().unwrap().id);
        window.set_enabled(false);
        unsafe { SendMessageW(window.0, RETRY_POLL, stale, 0) };
        assert!(snapshot().enabled_hour.is_none());
        CARE.with_borrow(|care| assert!(care.as_ref().unwrap().poll_retry.is_none()));

        FAIL_NEXT_POLL_TIMER.set(true);
        window.set_enabled(true);
        unsafe { SendMessageW(window.0, RETRY_POLL, stale, 0) };
        assert!(snapshot().enabled_hour.is_none());
        CARE.with_borrow(|care| {
            assert_ne!(care.as_ref().unwrap().poll_retry.as_ref().unwrap().id, stale);
        });
    }

    #[test]
    fn snapshot_reports_owner_readiness_and_only_the_native_accepted_frame() {
        assert!(snapshot().enabled_hour.is_none());
        // Creating the process before the hour cannot change this actual enable.
        let window = NativeSchedule::with_canvas("2026-12-04T13:00:01+08:00", true);
        assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-04T13"));
        CARE.with_borrow_mut(|care| {
            let care = care.as_mut().unwrap();
            assert!(care.schedule.claim("2026-12-04T13:02:00+08:00".into()).is_none());
            assert!(care.claim_offer("2026-12-04T15:02:00.123+08:00".into()).is_some());
        });
        let frame = |epoch, sequence, commit, compact, width: f64| {
            serde_json::from_value::<super::super::NotchFrame>(serde_json::json!({
                "epoch": epoch, "sequence": sequence, "commit": commit, "settledCompact": compact,
                "shape": {"width": width, "height": 36.0, "radius": 18.0,
                    "points": [[-7.0,0.0],[width+7.0,0.0],[width,7.0],[width,18.0],
                        [width-18.0,36.0],[18.0,36.0],[0.0,18.0],[0.0,7.0]]},
                "previous": null, "earlier": null, "shadowAlpha": 0.0
            })).unwrap()
        };
        let initial = frame(10_u64, 0_u64, true, true, 187.6);
        super::super::notch::install(window.0, Some(&initial), false).unwrap();
        super::super::NOTCH.set(Some(initial));
        assert!(super::super::set_notch_frame(window.0, frame(11, 1, false, false, 372.0)).unwrap());
        let prepared = serde_json::to_value(snapshot()).unwrap();
        assert_eq!(prepared["frame"]["commit"], false);
        assert!(super::super::set_notch_frame(window.0, frame(11, 2, true, false, 372.0)).unwrap());
        let accepted = serde_json::to_value(snapshot()).unwrap();
        assert_eq!(accepted["processId"], std::process::id());
        assert_eq!(accepted["claimed"], true);
        assert_eq!(
            accepted["activeClaim"],
            serde_json::json!({"slotId":"2026-12-04T15", "localTime":"2026-12-04T15:02:00.123+08:00"})
        );
        assert_eq!(accepted["frame"]["epoch"], 11);
        assert_eq!(accepted["frame"]["commit"], true);
        assert!(!super::super::set_notch_frame(window.0, frame(10, 99, true, false, 372.0)).unwrap());
        assert_eq!(serde_json::to_value(snapshot()).unwrap(), accepted);
        assert!(super::super::set_notch_frame(window.0, frame(12, 1, false, false, 187.6)).unwrap());
        assert_eq!(serde_json::to_value(snapshot()).unwrap()["frame"]["commit"], false);
        assert!(super::super::set_notch_frame(window.0, frame(12, 2, true, true, 187.6)).unwrap());
        assert!(!snapshot().claimed);
        assert!(snapshot().active_claim.is_none());
        stop(window.0);
        assert!(snapshot().enabled_hour.is_none());
    }

    #[test]
    fn native_timechange_records_correction_before_a_delayed_poll_crosses_shichen() {
        for (corrected, next_poll) in [
            ("2026-12-04T10:30:00+08:00", "2026-12-04T10:30:15+08:00"),
            ("2026-12-04T10:59:58+08:00", "2026-12-04T11:00:08+08:00"),
        ] {
            let window = NativeSchedule::new("2026-12-05T10:00:00+08:00");
            window.send(corrected, WM_TIMECHANGE, 0);
            window.send(next_poll, WM_TIMER, TIMER);
            CARE.with_borrow_mut(|care| {
                let schedule = &mut care.as_mut().unwrap().schedule;
                assert!(
                    schedule.claim("2026-12-04T11:02:00+08:00".into()).is_some(),
                    "the next shichen after correction at {corrected} must be eligible"
                );
                assert!(schedule.claim("2026-12-04T11:03:00+08:00".into()).is_none());
            });
            // A subsequent real time-change message keeps the claimed identity.
            window.send("2026-12-04T10:59:58+08:00", WM_TIMECHANGE, 0);
            window.send("2026-12-04T11:00:08+08:00", WM_TIMER, TIMER);
            CARE.with_borrow_mut(|care| {
                let schedule = &mut care.as_mut().unwrap().schedule;
                assert!(schedule.claim("2026-12-04T11:02:00+08:00".into()).is_none());
                assert!(schedule.claim("2026-12-04T13:02:00+08:00".into()).is_some());
            });
        }
    }

    #[test]
    fn a_small_native_clock_rollback_between_polls_skips_the_corrected_shichen() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        let poll = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
        // Thirteen seconds later, correct 13:02:08 back to 13:02:01.
        window.send_at(
            "2026-12-04T13:02:01+08:00",
            poll + Duration::from_secs(13),
            WM_TIMECHANGE,
            0,
        );
        window.send_at(
            "2026-12-04T13:02:06+08:00",
            poll + Duration::from_secs(18),
            WM_TIMER,
            TIMER,
        );
        CARE.with_borrow_mut(|care| {
            let schedule = &mut care.as_mut().unwrap().schedule;
            assert_eq!(schedule.enabled_hour, "2026-12-04T13");
            assert!(schedule.claim("2026-12-04T13:02:06+08:00".into()).is_none());
            assert!(schedule.claim("2026-12-04T15:02:00+08:00".into()).is_some());
        });
    }

    #[test]
    fn a_native_poll_before_the_timechange_message_still_skips_the_corrected_shichen() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        let poll = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
        // The wall clock was 13:02:10, then went back seven seconds before the poll.
        let corrected = "2026-12-04T13:02:03+08:00";
        window.send_at(corrected, poll + Duration::from_secs(15), WM_TIMER, TIMER);
        let eligible_before_message = CARE.with_borrow_mut(|care| {
            care.as_mut().unwrap().schedule.available(corrected).is_some()
        });
        window.send_at(
            "2026-12-04T13:02:03.010+08:00",
            poll + Duration::from_millis(15010),
            WM_TIMECHANGE,
            0,
        );
        CARE.with_borrow_mut(|care| {
            let schedule = &mut care.as_mut().unwrap().schedule;
            assert!(!eligible_before_message, "the poll could offer before WM_TIMECHANGE");
            assert_eq!(schedule.enabled_hour, "2026-12-04T13");
            assert!(schedule.claim("2026-12-04T13:02:04+08:00".into()).is_none());
            assert!(schedule.claim("2026-12-04T15:02:00+08:00".into()).is_some());
        });
    }

    #[test]
    fn a_late_timechange_keeps_the_small_rollback_seen_by_the_poll() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        TEST_IDLE_DESKTOP.set(true);
        let signals = record_signals();
        let poll = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
        window.send_at(
            "2026-12-04T13:02:09.975+08:00",
            poll + Duration::from_secs(15),
            WM_TIMER,
            TIMER,
        );
        assert!(signals.borrow().is_empty());
        assert!(claim(window.0).is_none());
        window.send_at(
            "2026-12-04T13:02:09.985+08:00",
            poll + Duration::from_millis(15010),
            WM_TIMECHANGE,
            0,
        );
        CARE.with_borrow_mut(|care| {
            let schedule = &mut care.as_mut().unwrap().schedule;
            assert_eq!(schedule.enabled_hour, "2026-12-04T13");
            assert!(schedule.claim("2026-12-04T13:02:10+08:00".into()).is_none());
            assert!(schedule.claim("2026-12-04T15:02:00+08:00".into()).is_some());
        });
    }

    #[test]
    fn rollback_evidence_survives_the_next_poll_before_a_delayed_timechange() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        TEST_IDLE_DESKTOP.set(true);
        let signals = record_signals();
        let poll = Instant::now();
        window.send_at("2026-12-04T13:01:40+08:00", poll, WM_TIMER, TIMER);
        window.send_at(
            "2026-12-04T13:01:54.975+08:00",
            poll + Duration::from_secs(15),
            WM_TIMER,
            TIMER,
        );
        window.send_at(
            "2026-12-04T13:02:09.975+08:00",
            poll + Duration::from_secs(30),
            WM_TIMER,
            TIMER,
        );
        let ready_before_notice = !signals.borrow().is_empty();
        let claim_before_notice = claim(window.0).is_some();

        window.send_at(
            "2026-12-04T13:02:09.980+08:00",
            poll + Duration::from_millis(30_005),
            WM_TIMECHANGE,
            0,
        );
        assert_eq!(
            (snapshot().enabled_hour.as_deref(), ready_before_notice, claim_before_notice),
            (Some("2026-12-04T13"), false, false)
        );
        assert!(claim(window.0).is_none());
        assert!(!snapshot().current_slot.unwrap().claimed);
        set_clock(
            "2026-12-04T15:02:00+08:00",
            poll + Duration::from_secs(2 * 60 * 60),
        );
        assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T15");
    }

    #[test]
    fn an_in_window_rollback_waits_for_a_timechange_after_the_next_poll() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        TEST_IDLE_DESKTOP.set(true);
        let signals = record_signals();
        let start = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
        window.send_at(
            "2026-12-04T13:02:09.975+08:00",
            start + Duration::from_secs(15),
            WM_TIMER,
            TIMER,
        );
        assert!(signals.borrow().is_empty());
        for (timer, elapsed, tick_time, claim_time) in [
            (CLOCK_RECHECK_TIMER, 15_100, "13:02:10.075", "13:02:10.077"),
            (TIMER, 30_000, "13:02:24.975", "13:02:24.977"),
        ] {
            let instant = start + Duration::from_millis(elapsed);
            window.send_at(&format!("2026-12-04T{tick_time}+08:00"), instant, WM_TIMER, timer);
            set_clock(
                &format!("2026-12-04T{claim_time}+08:00"),
                instant + Duration::from_millis(2),
            );
            let ready = !signals.borrow().is_empty();
            let claimed = claim(window.0).is_some();
            assert_eq!((ready, claimed), (false, false), "before WM_TIMECHANGE at {claim_time}");
        }
        window.send_at(
            "2026-12-04T13:02:24.980+08:00",
            start + Duration::from_millis(30_005),
            WM_TIMECHANGE,
            0,
        );
        window.send_at(
            "2026-12-04T13:02:25.975+08:00",
            start + Duration::from_secs(31),
            WM_TIMER,
            TIMER,
        );
        assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-04T13"));
        assert!(signals.borrow().is_empty());
        assert!(claim(window.0).is_none());
        assert!(!snapshot().current_slot.unwrap().claimed);

        window.send_at(
            "2026-12-04T15:02:00+08:00",
            start + Duration::from_secs(7_205),
            WM_TIMER,
            TIMER,
        );
        assert!(matches!(signals.borrow().as_slice(), [Signal::Ready]));
        assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T15");
    }

    #[test]
    fn a_second_small_clock_step_defers_claim_until_the_timechange_message() {
        for recheck_before_claim in [true, false] {
            let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
            TEST_IDLE_DESKTOP.set(true);
            let poll = Instant::now();
            window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
            window.send_at(
                "2026-12-04T13:02:09.990+08:00",
                poll + Duration::from_secs(15),
                WM_TIMER,
                TIMER,
            );
            // A 25 ms correction follows the ordinary 10 ms lag. The first
            // wait expires before the posted time-change notification arrives.
            if recheck_before_claim {
                window.send_at(
                    "2026-12-04T13:02:10.065+08:00",
                    poll + Duration::from_millis(15_100),
                    WM_TIMER,
                    CLOCK_RECHECK_TIMER,
                );
            }
            set_clock(
                "2026-12-04T13:02:10.070+08:00",
                poll + Duration::from_millis(15_105),
            );
            assert!(
                claim(window.0).is_none(),
                "claim before WM_TIMECHANGE (recheck already ran: {recheck_before_claim})"
            );
            assert!(!snapshot().current_slot.unwrap().claimed);

            window.send_at(
                "2026-12-04T13:02:10.075+08:00",
                poll + Duration::from_millis(15_110),
                WM_TIMECHANGE,
                0,
            );
            assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-04T13"));
            assert!(claim(window.0).is_none());
            set_clock(
                "2026-12-04T15:02:00+08:00",
                poll + Duration::from_secs(2 * 60 * 60),
            );
            assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T15");
        }
    }

    #[test]
    fn routine_poll_keeps_the_shichen_eligible_for_small_clock_rate_differences() {
        for (first_poll_ms, nominal_lag_ms, keeps_slewing) in [
            (15_000, 25_u32, false),
            (15_000, 10, true),
            (15_000, 50, true),
            (15_300, 50, true),
        ] {
            let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
            TEST_IDLE_DESKTOP.set(true);
            let signals = record_signals();
            let start = Instant::now();
            window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
            let start_wall = clock_sample().unwrap().wall;
            let tick_at = |elapsed: Duration, timer| {
                // Compare a stable 25 ms offset to a clock that continues losing
                // 10 or 50 ms every 15 seconds. No WM_TIMECHANGE arrives.
                let lag = if keeps_slewing {
                    elapsed / (15_000 / nominal_lag_ms)
                } else {
                    Duration::from_millis(nominal_lag_ms.into())
                };
                set_elapsed_clock(start_wall, start, elapsed, lag);
                unsafe { SendMessageW(window.0, WM_TIMER, timer, 0) };
            };
            let first_poll = Duration::from_millis(first_poll_ms);
            let release = first_poll + Duration::from_secs(30);
            tick_at(first_poll, TIMER);
            let interval = Duration::from_micros(100_010);
            let mut recheck = first_poll + interval;
            while recheck < release {
                tick_at(recheck, CLOCK_RECHECK_TIMER);
                assert!(signals.borrow().is_empty());
                assert!(claim(window.0).is_none());
                recheck += interval;
            }
            tick_at(release - Duration::from_millis(1), CLOCK_RECHECK_TIMER);
            assert!(signals.borrow().is_empty());
            assert!(claim(window.0).is_none());

            tick_at(release, TIMER);
            assert!(
                matches!(signals.borrow().as_slice(), [Signal::Ready]),
                "poll at {first_poll_ms} ms, nominal lag {nominal_lag_ms} ms, ongoing slew {keeps_slewing}"
            );
            assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T13");
            assert!(claim(window.0).is_none());
        }
    }

    #[test]
    fn irregular_rechecks_deliver_once_while_the_wall_clock_slews_at_a_steady_rate() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        TEST_IDLE_DESKTOP.set(true);
        let signals = record_signals();
        let start = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
        let wall = clock_sample().unwrap().wall;
        let mut ms = 15_000;
        let ready_at = loop {
            let elapsed = Duration::from_millis(ms);
            let lag = elapsed / 300;
            if elapsed - lag >= Duration::from_secs(365) {
                break None; // 13:08:00
            }
            set_elapsed_clock(wall, start, elapsed, lag);
            let timer = if ms == 15_000 { TIMER } else { CLOCK_RECHECK_TIMER };
            unsafe { SendMessageW(window.0, WM_TIMER, timer, 0) };
            if !signals.borrow().is_empty() {
                break Some(ms);
            }
            assert!(claim(window.0).is_none());
            // The last recheck in every 15 s interval is delivered after 400 ms.
            ms += if ms % 15_000 == 14_600 { 400 } else { 100 };
        };
        assert_eq!(ready_at, Some(45_000), "first Ready before the Beijing window closed");
        assert_eq!(clock_sample().unwrap().local_time(), "2026-12-04T13:02:39.850+08:00");

        // The front end can itself be 400 ms late consuming that Ready.
        let claim_time = Duration::from_millis(45_400);
        set_elapsed_clock(wall, start, claim_time, claim_time / 300);
        assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T13");
        assert!(settled_compact(window.0));
        for seconds in (60..=375).step_by(15) {
            let elapsed = Duration::from_secs(seconds);
            set_elapsed_clock(wall, start, elapsed, elapsed / 300);
            unsafe { SendMessageW(window.0, WM_TIMER, TIMER, 0) };
            assert!(claim(window.0).is_none());
        }
        assert!(matches!(signals.borrow().as_slice(), [Signal::Ready]));
    }

    #[test]
    fn repeated_small_corrections_cannot_establish_a_rate_outside_normal_slew() {
        // Individually these lose only 0.8 or 1.2 ms per 100 ms recheck.
        // Together they lose 120 or 180 ms per 15 s, above the 50 ms limit.
        for loss_us_per_ms in [8, 12] {
            let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
            TEST_IDLE_DESKTOP.set(true);
            let signals = record_signals();
            let start = Instant::now();
            window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
            let wall = clock_sample().unwrap().wall;
            for ms in (15_000..=60_000).step_by(100) {
                let lag = Duration::from_millis(25) + Duration::from_micros((ms - 15_000) * loss_us_per_ms);
                set_elapsed_clock(wall, start, Duration::from_millis(ms), lag);
                unsafe { SendMessageW(window.0, WM_TIMER, CLOCK_RECHECK_TIMER, 0) };
                assert!(signals.borrow().is_empty(), "premature Ready at {ms} ms");
                assert!(claim(window.0).is_none());
            }
        }
    }

    #[test]
    fn an_independent_rollback_during_a_long_recheck_renews_the_hold() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        TEST_IDLE_DESKTOP.set(true);
        let signals = record_signals();
        let start = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
        let wall = clock_sample().unwrap().wall;
        for ms in (15_000..=30_000).step_by(100) {
            let elapsed = Duration::from_millis(ms);
            set_elapsed_clock(wall, start, elapsed, elapsed / 1_500);
            unsafe { SendMessageW(window.0, WM_TIMER, TIMER, 0) };
        }
        // An extra 25 ms step over 14.9 s fits the ordinary poll allowance,
        // but exceeds the 10 ms per 15 s rate established by preceding reads.
        for ms in [44_900, 45_000, 59_900] {
            let elapsed = Duration::from_millis(ms);
            set_elapsed_clock(wall, start, elapsed, elapsed / 1_500 + Duration::from_millis(25));
            unsafe { SendMessageW(window.0, WM_TIMER, CLOCK_RECHECK_TIMER, 0) };
            assert!(signals.borrow().is_empty(), "premature Ready at {ms} ms");
            assert!(claim(window.0).is_none(), "premature claim at {ms} ms");
        }
        let notice = Duration::from_millis(59_905);
        let lag = notice / 1_500 + Duration::from_millis(25);
        set_elapsed_clock(wall, start, notice, lag);
        unsafe { SendMessageW(window.0, WM_TIMECHANGE, 0, 0) };
        assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-04T13"));
        assert!(claim(window.0).is_none());
        assert!(!snapshot().current_slot.unwrap().claimed);
        set_elapsed_clock(wall, start, notice + Duration::from_secs(7_200), lag);
        assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T15");
    }

    #[test]
    fn a_late_poll_allows_the_same_clock_slew_rate_over_its_actual_interval() {
        for (observed, after_wait, expected_boundary) in [
            ("13:02:10.249", "13:02:40.249", "2026-12-04T12"), // 51 ms over 15.3 s
            ("13:02:10.247", "13:02:40.247", "2026-12-04T13"), // exceeds slew plus resolution
        ] {
            let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
            TEST_IDLE_DESKTOP.set(true);
            let signals = record_signals();
            let start = Instant::now();
            window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
            let delayed = start + Duration::from_millis(15_300);
            window.send_at(&format!("2026-12-04T{observed}+08:00"), delayed, WM_TIMER, TIMER);
            assert_eq!(snapshot().enabled_hour.as_deref(), Some(expected_boundary), "{observed}");
            assert!(signals.borrow().is_empty());
            assert!(claim(window.0).is_none());

            window.send_at(
                &format!("2026-12-04T{after_wait}+08:00"),
                delayed + Duration::from_secs(30),
                WM_TIMER,
                TIMER,
            );
            if expected_boundary == "2026-12-04T12" {
                assert!(matches!(signals.borrow().as_slice(), [Signal::Ready]));
                assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T13");
            } else {
                assert!(signals.borrow().is_empty());
            }
            assert!(claim(window.0).is_none());
        }
    }

    #[test]
    fn fast_slew_while_expanded_preserves_the_rollback_on_return_to_the_idle_notch() {
        // A normal fast clock can partly recover or even overtake the old baseline.
        for (on_return, on_notice) in [
            ("13:02:24.978", "13:02:24.983"), // +3 ms since the 25 ms lag
            ("13:02:25.010", "13:02:25.015"), // +35 ms since the lag
        ] {
            for (poll_before_notice, claim_before_notice) in [(true, true), (false, true), (false, false)] {
                let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
                let signals = record_signals();
                let start = Instant::now();
                assert!(!super::super::collapsed());
                window.send_at("2026-12-04T13:01:55+08:00", start, WM_TIMER, TIMER);
                window.send_at(
                    "2026-12-04T13:02:09.975+08:00",
                    start + Duration::from_secs(15),
                    WM_TIMER,
                    TIMER,
                );
                assert!(signals.borrow().is_empty());
                TEST_IDLE_DESKTOP.set(true);
                let resumed_time = format!("2026-12-04T{on_return}+08:00");
                let resumed_at = start + Duration::from_secs(30);
                if poll_before_notice {
                    window.send_at(&resumed_time, resumed_at, WM_TIMER, TIMER);
                }
                if claim_before_notice {
                    set_clock(&resumed_time, resumed_at);
                    let ready = !signals.borrow().is_empty();
                    let claimed = claim(window.0).is_some();
                    assert_eq!((ready, claimed), (false, false), "{on_return}");
                }
                let notice_at = start + Duration::from_millis(30_005);
                window.send_at(
                    &format!("2026-12-04T{on_notice}+08:00"),
                    notice_at,
                    WM_TIMECHANGE,
                    0,
                );
                assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-04T13"));
                assert!(claim(window.0).is_none());
                assert!(!snapshot().current_slot.unwrap().claimed);
                assert!(signals.borrow().is_empty());
                let later = Duration::from_secs(2 * 60 * 60);
                let next_poll = notice_at + later;
                TEST_CLOCK.set(Some(ClockSample {
                    wall: clock_sample().unwrap().wall + later,
                    monotonic_read: Some((next_poll, next_poll)),
                }));
                assert_eq!(claim(window.0).unwrap().slot_id, "2026-12-04T15");
            }
        }
    }

    #[test]
    fn clock_adjustment_requires_a_direction_outside_the_sampling_bounds() {
        let start = Instant::now();
        let before = ClockSample {
            wall: UNIX_EPOCH + Duration::from_secs(1),
            monotonic_read: Some((start, start + Duration::from_millis(2))),
        };
        for (wall_ms, expected) in [
            (6, Some(ClockAdjustment::Backward)),
            (7, None),
            (15, None),
            (16, Some(ClockAdjustment::Forward)),
        ] {
            let sample = ClockSample {
                wall: before.wall + Duration::from_millis(wall_ms),
                monotonic_read: Some((
                    start + Duration::from_millis(10),
                    start + Duration::from_millis(14),
                )),
            };
            assert_eq!(
                sample.adjustment_since(&before, ClockTolerance::Resolution),
                expected,
                "wall interval: {wall_ms} ms"
            );
        }
    }

    #[test]
    fn a_frozen_verification_clock_only_rolls_back_when_its_wall_value_decreases() {
        let before = ClockSample {
            wall: UNIX_EPOCH + Duration::from_secs(1),
            monotonic_read: None,
        };
        assert_eq!(before.adjustment_since(&before, ClockTolerance::AllowSlew), None);
        let earlier = ClockSample { wall: before.wall - Duration::from_millis(1), ..before };
        assert_eq!(
            earlier.adjustment_since(&before, ClockTolerance::AllowSlew),
            Some(ClockAdjustment::Backward)
        );
    }

    #[test]
    fn an_owner_snapshot_reports_the_sampled_clock_source() {
        let _window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        assert_eq!(
            serde_json::to_value(snapshot()).unwrap()["clockSource"],
            "system"
        );
        let reading = clock_sample().unwrap();
        TEST_CLOCK.set(Some(ClockSample {
            monotonic_read: None,
            ..reading
        }));
        assert_eq!(
            serde_json::to_value(snapshot()).unwrap()["clockSource"],
            "file"
        );
    }

    #[test]
    fn a_forward_native_clock_adjustment_does_not_skip_an_unclaimed_shichen() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        let poll = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
        window.send_at(
            "2026-12-04T13:02:10+08:00",
            poll + Duration::from_secs(13),
            WM_TIMECHANGE,
            0,
        );
        CARE.with_borrow_mut(|care| {
            let schedule = &mut care.as_mut().unwrap().schedule;
            assert!(schedule.claim("2026-12-04T13:02:10+08:00".into()).is_some());
        });
    }

    #[test]
    fn a_small_forward_clock_adjustment_after_slew_keeps_the_current_offer() {
        for recheck_before_notice in [false, true] {
            let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
            TEST_IDLE_DESKTOP.set(true);
            let poll = Instant::now();
            window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
            window.send_at(
                "2026-12-04T13:02:09.990+08:00",
                poll + Duration::from_secs(15),
                WM_TIMER,
                TIMER,
            );
            assert!(claim(window.0).is_none(), "wait while the clock lag is ambiguous");

            // Either message can be the first to observe the 5 ms forward step.
            let (notice_time, elapsed_ms) = if recheck_before_notice {
                window.send_at(
                    "2026-12-04T13:02:10.095+08:00",
                    poll + Duration::from_millis(15_100),
                    WM_TIMER,
                    CLOCK_RECHECK_TIMER,
                );
                ("2026-12-04T13:02:10.105+08:00", 15_110)
            } else {
                ("2026-12-04T13:02:10.005+08:00", 15_010)
            };
            window.send_at(
                notice_time,
                poll + Duration::from_millis(elapsed_ms),
                WM_TIMECHANGE,
                0,
            );
            let offer = claim(window.0);
            assert!(
                offer.is_some_and(|offer| offer.slot_id == "2026-12-04T13"),
                "a forward adjustment must preserve the offer (recheck ran: {recheck_before_notice})"
            );
            assert_eq!(snapshot().enabled_hour.as_deref(), Some("2026-12-04T12"));
        }
    }

    #[test]
    fn a_late_forward_timechange_keeps_a_claim_before_its_first_frame() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        TEST_IDLE_DESKTOP.set(true);
        let signals = record_signals();
        let poll = Instant::now();
        window.send_at("2026-12-04T13:01:55+08:00", poll, WM_TIMER, TIMER);
        window.send_at(
            "2026-12-04T13:02:09.990+08:00",
            poll + Duration::from_secs(15),
            WM_TIMER,
            TIMER,
        );
        assert!(signals.borrow().is_empty());
        window.send_at(
            "2026-12-04T13:02:10.095+08:00",
            poll + Duration::from_millis(15_100),
            WM_TIMER,
            CLOCK_RECHECK_TIMER,
        );
        assert!(matches!(signals.borrow().as_slice(), [Signal::Ready]));
        let offer = claim(window.0).expect("the front end claims after Ready");
        assert!(snapshot().frame.is_none());

        window.send_at(
            "2026-12-04T13:02:10.105+08:00",
            poll + Duration::from_millis(15_110),
            WM_TIMECHANGE,
            0,
        );
        let after = snapshot();
        let active = after
            .active_claim
            .expect("the late notification revoked the active reminder");
        assert_eq!(active.slot_id, offer.slot_id);
        assert_eq!(active.local_time, offer.local_time);
        assert!(after.current_slot.unwrap().claimed);
        assert!(matches!(signals.borrow().as_slice(), [Signal::Ready]));
        assert!(claim(window.0).is_none());
    }

    #[test]
    fn a_clock_change_cancels_a_claim_that_is_no_longer_valid() {
        for corrected in [
            "2026-12-04T13:02:09.975+08:00", // rollback inside the same window
            "2026-12-04T13:08:00+08:00",     // end of the same window
            "2026-12-04T15:02:00+08:00",     // inside the next window
        ] {
            let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
            TEST_IDLE_DESKTOP.set(true);
            let signals = record_signals();
            let poll = Instant::now();
            window.send_at("2026-12-04T13:02:10+08:00", poll, WM_TIMER, TIMER);
            let offer = claim(window.0).expect("the current window offers the reminder");

            window.send_at(corrected, poll + Duration::from_millis(10), WM_TIMECHANGE, 0);
            assert!(snapshot().active_claim.is_none(), "clock changed to {corrected}");
            assert!(matches!(signals.borrow().as_slice(), [Signal::Ready, Signal::Cancel]));
            CARE.with_borrow(|care| {
                assert!(care.as_ref().unwrap().schedule.claimed_hours.contains(&offer.slot_id));
            });
        }
    }

    #[test]
    fn snapshot_reports_a_dismissed_claim_after_rollback_to_the_same_shichen() {
        let window = NativeSchedule::new("2026-12-04T12:59:00+08:00");
        window.send("2026-12-04T13:03:00+08:00", WM_TIMER, TIMER);
        CARE.with_borrow_mut(|care| {
            let care = care.as_mut().unwrap();
            assert!(care
                .claim_offer("2026-12-04T13:03:00+08:00".into())
                .is_some());
        });
        assert!(settled_compact(window.0));
        window.send("2026-12-04T12:59:00+08:00", WM_TIMECHANGE, 0);
        window.send("2026-12-04T13:01:00+08:00", WM_TIMER, TIMER);
        let evidence = serde_json::to_value(snapshot()).unwrap();
        assert_eq!(evidence["enabledHour"], "2026-12-04T12");
        assert_eq!(evidence["claimed"], false);
        assert!(evidence["activeClaim"].is_null());
        assert_eq!(
            evidence["currentSlot"],
            serde_json::json!({"id": "2026-12-04T13", "claimed": true})
        );

        window.send("2026-12-05T13:01:00+08:00", WM_TIMER, TIMER);
        assert_eq!(
            serde_json::to_value(snapshot()).unwrap()["currentSlot"],
            serde_json::json!({"id": "2026-12-05T13", "claimed": false})
        );
    }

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
    fn correcting_a_future_start_date_resumes_at_the_next_shichen() {
        let mut schedule = Schedule::default();
        schedule.enable("2026-12-05T10:00:00+08:00");
        assert!(schedule.available("2026-12-04T10:30:00+08:00").is_none());
        let offer = schedule.claim("2026-12-04T11:02:00+08:00".into());
        assert!(
            offer.is_some(),
            "the next slot on the corrected date must remain eligible"
        );
        assert_eq!(offer.unwrap().slot_id, "2026-12-04T11");
        assert!(schedule.claim("2026-12-04T13:02:00+08:00".into()).is_some());
    }

    #[test]
    fn rollback_deduplicates_claimed_slots_without_blocking_unseen_earlier_slots() {
        let mut schedule = Schedule::default();
        schedule.enable("2026-12-04T08:00:00+08:00");
        assert!(schedule.claim("2026-12-04T09:03:00+08:00".into()).is_some());
        assert!(schedule.claim("2026-12-05T11:03:00+08:00".into()).is_some());
        assert!(schedule.available("2026-12-04T10:30:00+08:00").is_none());
        assert!(schedule.claim("2026-12-04T11:03:00+08:00".into()).is_some());

        // Re-enabling must retain actual claims, including claims on the
        // previously incorrect date, without imposing a chronological cutoff.
        schedule.enable("2026-12-04T08:00:00+08:00");
        assert!(schedule.claim("2026-12-04T09:03:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-04T11:03:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-04T13:03:00+08:00".into()).is_some());
        assert!(schedule.claim("2026-12-05T11:03:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-05T13:03:00+08:00".into()).is_some());
    }

    #[test]
    fn correcting_into_an_open_window_waits_for_the_following_shichen() {
        let mut schedule = Schedule::default();
        schedule.enable("2026-12-05T10:00:00+08:00");
        assert!(schedule.claim("2026-12-04T11:03:00+08:00".into()).is_none());
        assert!(schedule.claim("2026-12-04T13:02:00+08:00".into()).is_some());
    }

    #[test]
    fn idle_threshold_handles_windows_tick_wrap_without_accepting_future_ticks() {
        assert!(!idle_elapsed(4000, 1001));
        assert!(idle_elapsed(4000, 1000));
        assert!(idle_elapsed(1000, u32::MAX - 1999));
        assert!(!idle_elapsed(1000, 1001));
    }
}
