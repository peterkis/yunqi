import type { BirthComparisonRequest, BirthYearRequest } from '@yunqi/contracts';

export type BirthSubmission = BirthYearRequest | BirthComparisonRequest;

export function sameBirthSubmission(left: BirthSubmission, right: BirthSubmission): boolean {
  if ('year' in left) return 'year' in right && left.year === right.year;
  return 'birthDate' in right && left.birthDate === right.birthDate && left.birthTime === right.birthTime;
}

export interface BirthDraft {
  mode: 'age' | 'year';
  primary: string;
  /** Typed age behind an unedited year-mode round trip. */
  ageBeforeYear?: string;
  /** Entered Gregorian year behind a derived age. */
  yearBeforeAge?: number;
  calendar: 'solar' | 'lunar';
  month: string;
  day: string;
  /** Explicitly chosen or previously submitted Gregorian date; not a unique preview. */
  selected: string;
  /** Gregorian day for the optional time entry; not a candidate selection. */
  timeFor?: string;
  time: string;
}
export const emptyBirthDraft: BirthDraft = {
  mode: 'age', primary: '', calendar: 'solar', month: '', day: '', selected: '', time: '',
};

/** Business date from a canonical API Beijing timestamp, never the device clock. */
export function beijingDate(localTime: string): string {
  return localTime.slice(0, 10);
}

export interface BirthReferenceDate {
  year: number;
  month: number;
  day: number;
}

/** Parse the date fields of a canonical Beijing date returned by the service. */
export function birthReferenceDate(localDate: string): BirthReferenceDate {
  return { year: Number(localDate.slice(0, 4)), month: Number(localDate.slice(5, 7)), day: Number(localDate.slice(8, 10)) };
}

/** A later month alone is conclusive; this month's day must be known. */
export function birthdayAdjustment(draft: BirthDraft, today: BirthReferenceDate | undefined): '月' | '日' | undefined {
  if (!today || draft.calendar !== 'solar') return undefined;
  const month = Number(draft.month);
  if (month > today.month) return '月';
  if (month === today.month && Number(draft.day) > today.day) return '日';
  return undefined;
}

/** Find the field that places an actual Gregorian birth in the future.
 * Lunar months require a converted candidate and must not be compared as civil months.
 */
export function futureSolarBirthSlot(draft: BirthDraft, year: number | undefined, today: BirthReferenceDate | undefined): 'month' | 'day' | undefined {
  if (!today || year !== today.year) return undefined;
  const adjustment = birthdayAdjustment(draft, today);
  return adjustment === '月' ? 'month' : adjustment === '日' ? 'day' : undefined;
}

/** Age estimate for an entered year when an exact Gregorian birthday is not known. */
export function approximateBirthAge(draft: BirthDraft, year: number, today: BirthReferenceDate): number {
  return today.year - year - Number(Boolean(birthdayAdjustment(draft, today)));
}

export const BIRTH_AGE_RANGE_ERROR = '年龄须为 0–120 岁';

export function isBirthAgeInRange(age: number): boolean {
  return Number.isInteger(age) && age >= 0 && age <= 120;
}

export function birthYear(draft: BirthDraft, today: BirthReferenceDate | undefined) {
  const enteredYear = draft.mode === 'age' ? draft.yearBeforeAge : undefined;
  if (!today || (!draft.primary && enteredYear === undefined)) return undefined;
  const value = Number(draft.primary);
  if (draft.mode === 'age' && enteredYear === undefined && !isBirthAgeInRange(value)) return undefined;
  if (draft.mode === 'year' && draft.primary.length !== 4) return undefined;
  const year = draft.mode === 'age'
    ? enteredYear ?? (today.year - value - Number(Boolean(birthdayAdjustment(draft, today))))
    : value;
  return year >= 1900 && year <= Math.min(2100, today.year) ? year : undefined;
}

/** A known attained age allows either of two adjacent Gregorian birth years. */
export function lunarAgeBirthYears(age: string, referenceYear: number | undefined): number[] {
  if (!age || !referenceYear || !isBirthAgeInRange(Number(age))) return [];
  const latest = referenceYear - Number(age);
  return [latest - 1, latest].filter(year => year >= 1900 && year <= 2100);
}

/** Ambiguous month/day candidates can still establish one Gregorian year. */
export function sharedBirthYear(candidates: readonly { birthDate: string }[] | undefined): number | undefined {
  const first = candidates?.[0]?.birthDate.slice(0, 4);
  return first && candidates?.every(({ birthDate }) => birthDate.startsWith(first + '-')) ? Number(first) : undefined;
}

export function attainedAge(birthDate: string, today: BirthReferenceDate): number {
  const year = Number(birthDate.slice(0, 4));
  const month = Number(birthDate.slice(5, 7));
  const day = Number(birthDate.slice(8, 10));
  const birthdayAhead = month > today.month || (month === today.month && day > today.day);
  return today.year - year - Number(birthdayAhead);
}

export type BirthSlot = 'primary' | 'month' | 'day';

function maxDay(draft: BirthDraft, year: number | undefined) {
  if (draft.calendar === 'lunar') return 30;
  const month = Number(draft.month);
  if (draft.mode === 'year' && draft.primary.length === 4) year = Number(draft.primary);
  if (month === 2) {
    const leap = year === undefined || (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0));
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Validate the proposed value before committing it to the draft. */
export function slotError(key: BirthSlot, raw: string, draft: BirthDraft, today: BirthReferenceDate | undefined) {
  if (raw === '') return '';
  if (!/^\d+$/.test(raw)) return '请使用数字填写';
  const value = Number(raw);
  if (key === 'primary') {
    if (draft.mode === 'age') return raw.length > 3 || !isBirthAgeInRange(value) ? BIRTH_AGE_RANGE_ERROR : '';
    const upper = Math.min(today?.year ?? 2100, 2100);
    if (raw.length > 4 || Number(raw.padEnd(4, '9')) < 1900 || Number(raw.padEnd(4, '0')) > upper)
      return `出生年份须在 1900–${upper} 年之间`;
    return '';
  }
  const next = { ...draft, [key]: raw };
  const upper = key === 'month' ? 12 : maxDay(next, birthYear(next, today));
  if (raw.length > 2 || value < 1 || value > upper)
    return `${key === 'month' ? '出生月' : '出生日'}须为 1–${upper}`;
  return '';
}

export function dayError(draft: BirthDraft, year: number | undefined) {
  const month = Number(draft.month), day = Number(draft.day);
  if (draft.month && (month > 12 || draft.month === '00')) return '请核对出生月（1–12）';
  if (!draft.day) return '';
  if (!month) return '请先填写出生月';
  const limit = maxDay(draft, year);
  return day > limit || day < 1 ? `请核对出生日（1–${limit}）` : '';
}
