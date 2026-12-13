import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { animateMotion } from '../../../../lib/motion';
import { useMotionLevel } from '../../../../providers/MotionProvider';
import { Delete, X } from 'lucide-react';
import { Button } from '../../../../components/design/Button';
import { NumericKeypad } from '../../../../components/design/NumericKeypad';
import { SegmentedControl } from '../../../../components/design/SegmentedControl';
import { useBirthPreview, useBirthReferenceDate } from '../hooks/useBirthEntry';
import { BIRTH_AGE_RANGE_ERROR, approximateBirthAge, attainedAge, birthdayAdjustment, birthReferenceDate, birthYear, dayError, futureSolarBirthSlot, isBirthAgeInRange, lunarAgeBirthYears, sharedBirthYear, slotError, type BirthSlot, type BirthDraft, type BirthSubmission } from '../presentation/birth-entry';
import { BirthEditSheet } from './BirthEditSheet';
import { BirthYearSeal } from './BirthYearSeal';
import '../../../../styles/views/birth-entry.css';

const slots: BirthSlot[] = ['primary', 'month', 'day'];
interface Props {
  draft: BirthDraft;
  onEdit: (draft: BirthDraft) => void;
  onReturn?: () => void;
  onClear: () => void;
  cleared: boolean;
  variant?: 'inline' | 'sheet';
  initialFocus?: BirthSlot;
  closing?: boolean;
  onExited?: () => void;
  onConfirm: (request: BirthSubmission, confirmationReferenceDate?: string) => void;
  comparisonDateChanged?: boolean;
  error?: string;
  pending: boolean;
}

export function BirthEntryForm({ draft: storedDraft, onEdit, onReturn, onConfirm, onClear, cleared, variant = 'inline', initialFocus = 'primary', closing = false, onExited, pending: comparing, comparisonDateChanged, error }: Props) {
  const inputs = useRef<Partial<Record<BirthSlot, HTMLInputElement>>>({});
  const [slot, setSlot] = useState<BirthSlot>(initialFocus);
  const [feedback, setFeedback] = useState<{ key: BirthSlot; message: string; kind: 'prefix' | 'error' | 'retained' }>();
  const leadingZero = feedback?.kind === 'prefix' ? feedback.key : undefined;
  const rejected = feedback?.kind === 'error' ? feedback : undefined;
  const retained = feedback?.kind === 'retained' ? feedback : undefined;
  const inputBlocked = Boolean(leadingZero || rejected);
  const mounted = useRef(false);
  const checkingRef = useRef(false);
  const focusAfterSwitch = useRef(false);
  const [checkingDate, setCheckingDate] = useState(false);
  const [preflightDateChanged, setDateChanged] = useState(false);
  const dateChanged = preflightDateChanged || comparisonDateChanged;
  const pending = comparing || checkingDate;
  const motion = useMotionLevel();
  const shake = useRef<Animation | undefined>(undefined);
  const monthGroup = useId();
  const statusId = useId();
  const timePanelId = useId();
  const hourField = useRef<HTMLInputElement>(null);
  const previousTimeFor = useRef(storedDraft.timeFor);
  const [modeConversion, setModeConversion] = useState<{ draft: BirthDraft; date: string; referenceDate?: string }>();
  const clock = useBirthReferenceDate();
  const ageMode = storedDraft.mode === 'age';
  const pinnedYear = ageMode ? storedDraft.yearBeforeAge : undefined;
  const inferredYear = birthYear(storedDraft, clock.today);
  const adjustment = pinnedYear === undefined ? birthdayAdjustment(storedDraft, clock.today) : undefined;
  const yearAge = inferredYear !== undefined && clock.today ? approximateBirthAge(storedDraft, inferredYear, clock.today) : undefined;
  const invalid = dayError(storedDraft, inferredYear);
  const futureSlot = futureSolarBirthSlot(storedDraft, inferredYear, clock.today);
  const { primary: enteredPrimary, calendar, month, day, selected: pinnedDate } = storedDraft;
  const complete = Boolean(Number(month) && Number(day) && !invalid);
  // An entered year remains authoritative even when lunar month/day are added later.
  const exactLunarAge = ageMode && pinnedYear === undefined && calendar === 'lunar' && complete;
  // Current-year previews hide future dates, even when the year is fixed.
  const currentYearPreview = complete && inferredYear !== undefined && inferredYear === clock.today?.year;
  const previewReferenceDate = exactLunarAge || currentYearPreview ? clock.localDate : undefined;
  const confirmWithFreshDate = ageMode || currentYearPreview;
  const requests = useMemo(() => {
    if (!complete) return undefined;
    const years = exactLunarAge
      ? lunarAgeBirthYears(enteredPrimary, previewReferenceDate ? Number(previewReferenceDate.slice(0, 4)) : undefined)
      : inferredYear === undefined ? [] : [inferredYear];
    return years.length ? years.map(year => ({ year, calendar, month: Number(month), day: Number(day) })) : undefined;
  }, [complete, exactLunarAge, enteredPrimary, previewReferenceDate, inferredYear, calendar, month, day]);
  const preview = useBirthPreview(requests, month.length === 2 && day.length === 2);
  const enterIntent = useRef<typeof requests>(undefined);
  const today = clock.today;
  const matches = exactLunarAge && today
    ? preview.matches?.filter(item => attainedAge(item.birthDate, today) === Number(enteredPrimary))
    : preview.matches;
  // If a confirmed candidate no longer fits after a clock refresh, never substitute another date.
  const selected = pinnedDate
    ? matches?.find(item => item.birthDate === pinnedDate)
    : matches?.length === 1 ? matches[0] : undefined;
  // The previous unique preview can bridge a rapid round trip while loading,
  // but it never participates in selection and is ignored once results settle.
  const pendingModeDate = requests && !matches && !preview.failed && modeConversion?.draft === storedDraft
    && modeConversion.referenceDate === clock.localDate ? modeConversion.date : undefined;
  const knownBirthDate = selected?.birthDate || (!ageMode || pinnedYear !== undefined ? pinnedDate : '') || pendingModeDate;
  const confirmedAge = knownBirthDate && today ? attainedAge(knownBirthDate, today) : undefined;
  const age = confirmedAge ?? yearAge;
  // When age is derived, editing the date or a clock refresh recalculates the
  // displayed age, not the explicitly entered Gregorian year.
  const draft = pinnedYear !== undefined && age !== undefined
    ? { ...storedDraft, primary: futureSlot ? '' : String(age) }
    : storedDraft;
  // A previously typed age is only a round-trip aid while the exact date remains unresolved.
  const retainedAge = knownBirthDate ? undefined : draft.ageBeforeYear;
  const unresolvedLunarYear = draft.calendar === 'lunar' && complete && inferredYear !== undefined && (!selected || clock.failed);
  const ageInRange = age === undefined || isBirthAgeInRange(age);
  const ageOutOfRange = ageMode && !ageInRange && !futureSlot;
  const canSwitchToAge = knownBirthDate ? confirmedAge !== undefined && !clock.failed && ageInRange
    : retainedAge !== undefined || (!unresolvedLunarYear && ageInRange);
  const year = exactLunarAge ? (selected ? Number(selected.birthDate.slice(0, 4)) : sharedBirthYear(matches)) : inferredYear;
  const timeAvailable = Boolean(selected?.boundaries.length);
  const knowsTime = Boolean(selected && draft.timeFor === selected.birthDate);
  const annualOnly = !draft.day && rejected?.key !== 'day' && !invalid && (!draft.month || Number(draft.month) > 0);
  const allow = Boolean(!inputBlocked && !futureSlot && !ageOutOfRange && year && (!confirmWithFreshDate || !clock.failed) &&
    (annualOnly || (selected && (!timeAvailable || !knowsTime || draft.time))));

  function focus(key: BirthSlot) {
    setSlot(key);
    inputs.current[key]?.focus();
    inputs.current[key]?.select();
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (variant !== 'sheet') return;
    // The sheet can reverse its exit without unmounting the form. Each opening
    // starts a fresh edit of the parent's restored draft, not its old UI intent.
    enterIntent.current = undefined;
    focusAfterSwitch.current = false;
    if (closing) return;
    setFeedback(undefined);
    setDateChanged(false);
    setModeConversion(undefined);
  }, [variant, closing]);
  useEffect(() => {
    // A cold route can finish loading after the reader has already used the
    // shell. A targeted main is the user's skip destination. Only take over
    // the router's default focus or a control that has become unavailable.
    const active = document.activeElement;
    const main = inputs.current.primary?.closest('main');
    const unclaimed = !active || active === document.body || active === document.documentElement ||
      (active === main && !active.matches(':target')) || active.closest('[hidden], [inert]');
    if (!closing && (variant === 'sheet' || unclaimed)) focus(initialFocus);
    return () => { shake.current?.cancel(); };
  }, [variant, initialFocus, closing]);
  useEffect(() => {
    if (draft.timeFor && draft.timeFor !== previousTimeFor.current) hourField.current?.focus({ preventScroll: true });
    previousTimeFor.current = draft.timeFor;
  }, [draft.timeFor]);
  useEffect(() => { if (error) inputs.current[slot]?.focus(); }, [error]);
  useEffect(() => {
    if (!pending && focusAfterSwitch.current) {
      focusAfterSwitch.current = false;
      focus('primary');
    }
  }, [pending, draft.mode]);

  function update(patch: Partial<BirthDraft>) {
    enterIntent.current = undefined;
    setFeedback(undefined);
    setDateChanged(false);
    onEdit({ ...storedDraft, selected: '', timeFor: undefined, time: '', ageBeforeYear: undefined, yearBeforeAge: patch.primary === undefined ? pinnedYear : undefined, ...patch });
  }
  function reject(key: BirthSlot, message: string, kind: 'error' | 'retained' = 'error') {
    enterIntent.current = undefined;
    setFeedback({ key, message, kind });
    shake.current?.cancel();
    if (motion === 'full') {
      shake.current = animateMotion(inputs.current[key]?.closest('label') ?? null, motion, [
        { transform: 'translateX(0)' }, { transform: 'translateX(calc(-1 * var(--space-1)))' },
        { transform: 'translateX(var(--space-1))' }, { transform: 'translateX(0)' },
      ], '--birth-shake-duration', '--ease-standard');
    }
  }
  function enter(key: BirthSlot, raw: string, deleting = false) {
    // Keep a typed leading zero out of the stored date while accepting 01–09.
    if (key !== 'primary' && raw === '0' && deleting) raw = '';
    if (key !== 'primary' && raw === '0') {
      if (leadingZero === key) reject(key, slotError(key, '00', draft, clock.today));
      else {
        enterIntent.current = undefined;
        setFeedback({ key, kind: 'prefix', message: '请继续输入 1–9，完成两位数录入' });
      }
      return;
    }
    const message = slotError(key, raw, draft, clock.today);
    if (message) {
      const appendedDigit = raw.slice(0, -1) === draft[key] && /^\d$/.test(raw.slice(-1));
      reject(key, message, complete && appendedDigit && !leadingZero ? 'retained' : 'error');
      return;
    }
    let value = raw;
    if (key !== 'primary' && raw.length === 1 &&
        (leadingZero === key || Number(raw) >= (key === 'month' ? 2 : 4))) value = '0' + raw;
    update({ [key]: value });
    if (key === 'primary' && (ageMode ? value.length === 3 || value.length === 2 && !/^1[012]$/.test(value) : value.length === 4)) focus('month');
    if (key === 'month' && value.length === 2 && Number(value) >= 1 && Number(value) <= 12) focus('day');
  }
  function backspace(key: BirthSlot) {
    if (feedback?.key === key && (leadingZero || !draft[key])) {
      setFeedback(undefined);
      return;
    }
    const target = !draft[key] && key !== 'primary' ? slots[slots.indexOf(key) - 1] : key;
    enter(target, draft[target].slice(0, -1), true);
    focus(target);
    const input = inputs.current[target];
    input?.setSelectionRange(input.value.length, input.value.length);
  }
  function virtualKey(value: string) {
    if (value === '清空' && variant === 'inline') { onClear(); return; }
    if (value === '清空') { enterIntent.current = undefined; setFeedback(undefined); setDateChanged(false); onClear(); focus('primary'); return; }
    if (value === '退格') { backspace(slot); return; }
    const input = inputs.current[slot];
    if (!input) return;
    const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start;
    if (document.activeElement !== input) {
      input.focus();
      input.setSelectionRange(start, end);
    }
    enter(slot, leadingZero === slot ? value : draft[slot].slice(0, start) + value + draft[slot].slice(end));
  }
  function onFormKey(event: KeyboardEvent<HTMLFormElement>) {
    if (pending || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        event.target instanceof HTMLInputElement) return;
    if (/^\d$/.test(event.key) || event.key === 'Backspace') {
      event.preventDefault(); virtualKey(event.key === 'Backspace' ? '退格' : event.key);
    }
  }
  async function confirm() {
    if (!year || !allow || pending || checkingRef.current) return;
    const request: BirthSubmission | undefined = annualOnly ? { year } : selected
      ? { birthDate: selected.birthDate, ...(timeAvailable && knowsTime ? { birthTime: draft.time.length === 5 ? draft.time + ':00' : draft.time } : {}) }
      : undefined;
    if (!request) return;
    if (confirmWithFreshDate) {
      let freshDate: string | undefined;
      checkingRef.current = true;
      setCheckingDate(true);
      setDateChanged(false);
      try {
        freshDate = await clock.readFreshDate();
        if (!mounted.current || !freshDate) return;
        if (freshDate !== clock.localDate) {
          // The refreshed query drives a new preview; never submit on behalf of the previous click.
          setDateChanged(true);
          return;
        }
      } catch {
        // The clock query exposes a retry; do not submit with a stale reference date.
        return;
      } finally {
        checkingRef.current = false;
        if (mounted.current) setCheckingDate(false);
      }
      onConfirm(request, freshDate);
      return;
    }
    onConfirm(request);
  }
  useEffect(() => {
    if (!requests || enterIntent.current !== requests || (!matches && !preview.failed)) return;
    enterIntent.current = undefined;
    if (selected && allow) void confirm();
  }, [requests, matches, preview.failed, selected, allow]);
  function onSlotKey(event: KeyboardEvent<HTMLInputElement>, key: BirthSlot) {
    if (leadingZero === key && /^\d$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault(); enter(key, event.key); return;
    }
    if (event.key === 'Backspace' && (leadingZero === key || !draft[key])) { event.preventDefault(); backspace(key); }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault(); focus(slots[Math.max(0, Math.min(2, slots.indexOf(key) + (event.key === 'ArrowRight' ? 1 : -1)))]);
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (pending || inputBlocked) return;
      if (requests && !matches && !preview.failed) {
        enterIntent.current = requests;
        preview.flush();
      } else void confirm();
    }
  }
  async function switchMode(mode: BirthDraft['mode']) {
    if (mode === draft.mode || pending || checkingRef.current) return;
    const conversionDate = selected?.birthDate || draft.selected || pendingModeDate;
    const restoredYear = exactLunarAge && conversionDate ? Number(conversionDate.slice(0, 4)) : year;
    let conversionReferenceDate = clock.localDate;
    let primary = mode === 'year' ? restoredYear : retainedAge ?? age;
    const ageBeforeYear = mode === 'year' && pinnedYear === undefined ? draft.primary || undefined : undefined;
    enterIntent.current = undefined;
    setFeedback(undefined);
    setDateChanged(false);
    const enteredYear = !ageMode && /^\d{4}$/.test(draft.primary) ? Number(draft.primary) : undefined;
    if (mode === 'age' && (conversionDate || (enteredYear !== undefined && retainedAge === undefined))) {
      // The minute poll may still be showing yesterday, even with just a year or month.
      checkingRef.current = true;
      setCheckingDate(true);
      try {
        const freshDate = await clock.readFreshDate();
        if (!mounted.current || !freshDate) return;
        conversionReferenceDate = freshDate;
        const reference = birthReferenceDate(freshDate);
        const freshYear = birthYear(draft, reference);
        primary = conversionDate ? attainedAge(conversionDate, reference)
          : freshYear === undefined ? undefined : approximateBirthAge(draft, freshYear, reference);
        if (primary === undefined || !isBirthAgeInRange(primary)) return;
        focusAfterSwitch.current = true;
      } catch {
        // Stay in year mode; the clock query exposes a retry.
        return;
      } finally {
        checkingRef.current = false;
        if (mounted.current) setCheckingDate(false);
      }
    }
    const nextDraft = { ...draft, mode, primary: primary === undefined ? '' : String(primary),
      ageBeforeYear, yearBeforeAge: mode === 'age' && draft.ageBeforeYear === undefined ? enteredYear : undefined };
    setModeConversion(conversionDate ? { draft: nextDraft, date: conversionDate, referenceDate: conversionReferenceDate } : undefined);
    onEdit(nextDraft);
    if (!focusAfterSwitch.current) focus('primary');
  }
  const yearPrefix = pinnedYear !== undefined ? '公历' : exactLunarAge ? '对应公历' : adjustment ? '按' + adjustment + '修正' : draft.calendar === 'lunar' ? '推算公历' : '推算';
  const badge = year !== undefined && (ageMode || (age !== undefined && age >= 0))
    ? (ageMode ? `${yearPrefix} ${year} 年` : `${selected || (complete && draft.calendar === 'solar') ? '周岁' : '约'} ${age} 岁`)
    : undefined;
  const inline = variant === 'inline';
  const primaryLabel = ageMode ? '当前年龄' : '公历出生年';
  const inputProblem = rejected?.message || invalid || (futureSlot === 'month' ? '出生年月晚于当前北京日期'
    : futureSlot === 'day' ? '出生日期晚于当前北京日期' : '');
  const yearProblem = draft.primary && (exactLunarAge ? !requests : !year) && (ageMode || draft.primary.length === 4)
    ? '请核对年龄或出生年份' : '';
  const otherFailure = inputProblem || error || (clock.failed ? '获取当前北京日期失败' : '') || yearProblem
    || (preview.failed ? '日期预览失败' : '') || (matches?.length === 0
      ? exactLunarAge ? '未找到符合所填周岁的农历出生日期，请核对年龄和农历月日。'
        : '未找到可计算日期，请核对月日、历法或年份。' : '');
  const failure = otherFailure || (ageOutOfRange ? BIRTH_AGE_RANGE_ERROR : '');
  const retry = !inputProblem && !error && (clock.failed ? clock.retry : preview.failed ? preview.retry : undefined);
  const hasChoices = !!matches?.length && (matches.length > 1 || !selected);
  const ambiguous = hasChoices && !selected;
  const tone = failure ? 'error' : dateChanged || retained || ambiguous || selected?.boundaries.length ? 'attention' : 'normal';
  let hint = '先填年龄或出生年份，月日可稍后补全';
  if (feedback?.kind === 'prefix') hint = feedback.message;
  else if (!clock.today) hint = '正在获取当前北京日期…';
  else if (ambiguous) {
    if (matches?.length === 1) hint = '原日期已不匹配，请核对并选择对应日期。';
    else hint = exactLunarAge ? '该农历月日有多个日期符合所填周岁，请选择。' : '该农历月日在所填公历年内有多个匹配，请核对。';
  }
  else if (requests) hint = '正在核对出生日期…';
  else if (year) hint = `公历 ${year} 年 · 可查看年度对照`;
  if (year && ageMode && adjustment && !failure && !complete && !feedback) hint = '已按出生' + adjustment + '自动修正为 ' + year + ' 年';
  const form = <form className={'birth-entry birth-entry--' + variant} aria-label="出生运气输入" onKeyDown={onFormKey} aria-busy={pending} onSubmit={event => { event.preventDefault(); void confirm(); }}>
      <div className="birth-entry__canvas">
      <header className="birth-entry__head"><h2>填写出生信息</h2>
        <SegmentedControl slidingIndicator={false} label="月日历法" compact value={draft.calendar} disabled={pending}
          segments={[{ value: 'solar', label: '公历' }, { value: 'lunar', label: '农历' }]}
          onChange={calendar => update({ calendar })} />
        {onReturn && <Button variant="icon" aria-label="关闭修改" disabled={pending} onClick={onReturn}><X size={18} aria-hidden="true" /></Button>}
      </header>
      <fieldset disabled={pending} className="birth-entry__body">
        <SegmentedControl slidingIndicator={false} label="出生年份录入方式" value={draft.mode}
          segments={[{ value: 'age', label: '按年龄推算', disabled: !ageMode && !canSwitchToAge }, { value: 'year', label: '按出生年份' }]} onChange={switchMode} />
        {inline && <BirthYearSeal year={year} hint={badge} annualLabels={selected?.annualLabels} multipleDates={ambiguous} />}
        <div className="birth-slots" role="group" aria-label={draft.calendar === 'solar' ? '出生日期（公历）' : '出生月日（农历）'}>
          {slots.map((key, index) => <label key={key} className="birth-slot" data-year={key === 'primary' && !ageMode || undefined}
            data-three-digits={key === 'primary' && ageMode && draft.primary.length === 3 || undefined} data-active={slot === key} data-invalid={rejected?.key === key || futureSlot === key || key === 'primary' && ageOutOfRange || key === 'day' && !!invalid || undefined}>
            <span>{[primaryLabel, '出生月', '出生日'][index]}</span>
            <span className="birth-slot__value"><input ref={node => { if (node) inputs.current[key] = node; }}
              data-return-focus={inline ? 'birth-input-' + key : undefined}
              aria-label={key === 'primary' ? (ageMode ? '年龄' : '年') : key === 'month' ? '月' : '日'}
              aria-invalid={rejected?.key === key || futureSlot === key || key === 'primary' && ageOutOfRange || key === 'day' && !!invalid || undefined} aria-describedby={statusId}
              inputMode="none" autoComplete="off" type="text" value={draft[key]} placeholder="—"
              onFocus={event => {
                setFeedback(previous => previous?.kind === 'prefix' && previous.key !== key ? undefined : previous);
                setSlot(key); event.target.select();
              }}
              onChange={event => enter(key, event.target.value, (event.nativeEvent as InputEvent).inputType?.startsWith('delete'))} onKeyDown={event => onSlotKey(event, key)}
              onPaste={event => {
                const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(event.clipboardData.getData('text').trim());
                if (!parts) return;
                event.preventDefault();
                const pasted = { mode: 'year', calendar: 'solar', primary: parts[1], month: parts[2], day: parts[3] } as const;
                const next = { ...draft, ...pasted };
                for (const field of slots) {
                  const message = slotError(field, next[field], next, clock.today);
                  if (message) { reject(field, message); focus(field); return; }
                }
                update(pasted); focus('day');
              }} /><small>{[ageMode ? '岁' : '年','月','日'][index]}</small></span>
            {!inline && key === 'primary' && badge && <span className="birth-slot__badge">{badge}</span>}
          </label>)}
        </div>
        <div className="birth-entry__preview" data-tone={tone}>
          <div className="birth-entry__preview-copy" id={statusId} aria-live="polite">
            {dateChanged && <span>北京日期已变更，请重新核对并确认。 </span>}
            {retained && !failure && <span>{retained.message}。 </span>}
            {retry ? <button type="button" onClick={() => void retry()}>{failure} · 重试</button>
              : failure ? <span role={error ? 'alert' : undefined}>{failure}</span>
              : selected && !inputBlocked ? <>
                <span data-preview-date={selected.birthDate}>{selected.lunarLabel ? '农历' + selected.lunarLabel + ' · ' : '公历 '}{selected.birthDate}</span>
                {!inline && <> · {selected.annualLabels.map(label => label.split(' · ')[0]).join('／')}</>}
                {' · '}{timeAvailable ? '当日有交界' : '无交界'}
                {inline && badge && (!ageMode || adjustment || draft.calendar === 'lunar') && <> · <span>{badge}</span></>}
              </> : hint}
          </div>
          {!failure && !inputBlocked && timeAvailable && <button type="button" className="birth-entry__time-toggle" aria-expanded={knowsTime} aria-controls={timePanelId}
            onClick={() => onEdit({ ...draft, timeFor: knowsTime ? undefined : selected?.birthDate, time: '' })}>{knowsTime ? '时刻不详' : '补录时刻 ›'}</button>}
        </div>
        {!otherFailure && hasChoices && matches && <fieldset className="birth-entry__matches"><legend>选择对应公历日期</legend>
          {matches.map(item => <label key={item.birthDate}><input type="radio" name={monthGroup} checked={draft.selected === item.birthDate}
            onChange={() => update({ selected: item.birthDate,
              ...(draft.timeFor === item.birthDate ? { timeFor: draft.timeFor, time: draft.time } : {}) })} />{item.lunarLabel} · {item.birthDate}</label>)}
          {!selected && !ageMode && <Button variant="text" disabled={inputBlocked} onClick={() => year && onConfirm({ year })}>仅按年份对照</Button>}
        </fieldset>}
        <div id={timePanelId} data-disclosure-panel="" hidden={!knowsTime} inert={!knowsTime}>
          {!failure && timeAvailable && <p className="birth-entry__boundaries">{selected?.boundaries.map(item => item.label + ' ' + item.at.localTime.slice(11, 19)).join(' · ')}</p>}
          {!failure && !inputBlocked && timeAvailable && <label className="birth-entry__time">出生时刻<input ref={hourField} data-return-focus={inline ? 'birth-input-time' : undefined} type="time" step="1" disabled={!knowsTime} value={knowsTime ? draft.time : ''}
            onChange={event => onEdit({ ...draft, time: event.target.value })} /></label>}
        </div>
      </fieldset>
      </div>
      <div className="birth-entry__dock">
        <NumericKeypad className="birth-keypad" disabled={pending} onKey={virtualKey}
          clearLabel={inline ? '清空本次资料' : '清空输入'} backspaceIcon={inline ? <Delete size={20} aria-hidden="true" /> : undefined} />
        <Button type="submit" disabled={!allow || pending}>{checkingDate ? '正在核对北京日期…' : pending ? '正在对照…' : annualOnly ? '仅按年份对照' : '确认并对照'}</Button>
        {!inline && <p className="birth-entry__privacy">本次修改确认后生效，关闭可返回原对照。</p>}
      </div>
      {cleared && <span className="visually-hidden" role="status">{variant === 'sheet' ? '已清空输入' : '已清空本次资料'}</span>}
    </form>;
  if (variant === 'inline') return form;
  return <BirthEditSheet closing={closing} pending={pending} onReturn={onReturn} onExited={onExited}>{form}</BirthEditSheet>;
}
