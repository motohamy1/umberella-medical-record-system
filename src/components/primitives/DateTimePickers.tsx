'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { addDaysToDateKey, getCairoDateKey } from '@/lib/timezone';
import type { Locale } from '@/i18n';

export interface ParsedHHMM {
  hour24: number;
  minute: number;
  hour12: number;
  period: 'AM' | 'PM';
}

export function parseHHMM(hhmm: string): ParsedHHMM {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  const hour24 = match ? Number(match[1]) : 16;
  const minute = match ? Number(match[2]) : 0;
  const period: 'AM' | 'PM' = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { hour24, minute, hour12, period };
}

export function toHHMM(hour12: number, minute: number, period: 'AM' | 'PM'): string {
  const h12 = Math.max(1, Math.min(12, Math.floor(hour12)));
  const min = Math.max(0, Math.min(59, Math.floor(minute)));
  let h24 = h12 % 12;
  if (period === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function formatTime12h(hhmm: string, locale: Locale): string {
  const { hour12, minute, period } = parseHHMM(hhmm);
  const suffix =
    locale === 'ar' ? (period === 'AM' ? 'ص' : 'م') : period;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function formatDurationBadge(minutes: number, locale: Locale): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (locale === 'ar') {
    if (hrs > 0 && mins > 0) return `${hrs}س ${mins}د`;
    if (hrs > 0) return `${hrs} ساعة`;
    return `${mins} دقيقة`;
  }
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

export function formatDateLabel(dateKey: string, locale: Locale, todayKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  if (!match) return dateKey;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
  const formatted = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
  if (dateKey === todayKey) {
    return locale === 'ar' ? `اليوم · ${formatted}` : `Today · ${formatted}`;
  }
  if (dateKey === addDaysToDateKey(todayKey, 1)) {
    return locale === 'ar' ? `غداً · ${formatted}` : `Tomorrow · ${formatted}`;
  }
  return formatted;
}

export interface CalendarCell {
  dateKey: string;
  day: number;
  inMonth: boolean;
}

/** Builds a 6-week (42-cell) calendar grid starting Saturday -> Friday for Egypt. */
export function buildCalendarMonthGrid(year: number, monthIndex0: number): CalendarCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex0, 1));
  const offsetFromSat = (firstOfMonth.getUTCDay() + 1) % 7;
  const cells: CalendarCell[] = [];

  for (let i = 0; i < 42; i++) {
    const dt = new Date(Date.UTC(year, monthIndex0, 1 - offsetFromSat + i));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    cells.push({
      dateKey: `${yy}-${mm}-${dd}`,
      day: dt.getUTCDate(),
      inMonth: dt.getUTCMonth() === monthIndex0,
    });
  }
  return cells;
}

function parseDateParts(dateKey: string): { year: number; monthIndex0: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) {
    const now = new Date();
    return { year: now.getUTCFullYear(), monthIndex0: now.getUTCMonth() };
  }
  return { year: Number(m[1]), monthIndex0: Number(m[2]) - 1 };
}

function useDismissPopover(
  open: boolean,
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void
) {
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, containerRef, onClose]);
}

const WEEKDAY_HEADERS_AR = ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'];
const WEEKDAY_HEADERS_EN = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'];

export function DatePicker({
  value,
  onChange,
  locale,
  todayKey,
  ariaLabel,
  showStepButtons = true,
  className = '',
}: {
  value: string;
  onChange: (dateKey: string) => void;
  locale: Locale;
  todayKey?: string;
  ariaLabel?: string;
  showStepButtons?: boolean;
  className?: string;
}) {
  const isAr = locale === 'ar';
  const resolvedToday = useMemo(() => todayKey || getCairoDateKey(), [todayKey]);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => parseDateParts(value || resolvedToday));
  const containerRef = useRef<HTMLDivElement | null>(null);

  useDismissPopover(open, containerRef, () => setOpen(false));

  const grid = useMemo(
    () => buildCalendarMonthGrid(viewMonth.year, viewMonth.monthIndex0),
    [viewMonth.year, viewMonth.monthIndex0]
  );

  const monthLabel = useMemo(() => {
    const dt = new Date(Date.UTC(viewMonth.year, viewMonth.monthIndex0, 15));
    return new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  }, [viewMonth.year, viewMonth.monthIndex0, isAr]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewMonth.year, viewMonth.monthIndex0 + delta, 1));
    setViewMonth({ year: dt.getUTCFullYear(), monthIndex0: dt.getUTCMonth() });
  };

  const quickDays = [
    { label: isAr ? 'اليوم' : 'Today', key: resolvedToday },
    { label: isAr ? 'غداً' : 'Tomorrow', key: addDaysToDateKey(resolvedToday, 1) },
    { label: isAr ? '+٢ يوم' : '+2 Days', key: addDaysToDateKey(resolvedToday, 2) },
    { label: isAr ? '+أسبوع' : '+7 Days', key: addDaysToDateKey(resolvedToday, 7) },
  ];

  const headers = isAr ? WEEKDAY_HEADERS_AR : WEEKDAY_HEADERS_EN;

  return (
    <div ref={containerRef} className={`relative inline-flex items-center gap-1 ${className}`}>
      {showStepButtons && (
        <button
          type="button"
          onClick={() => onChange(addDaysToDateKey(value || resolvedToday, -1))}
          aria-label={isAr ? 'اليوم السابق' : 'Previous day'}
          className="h-10 w-8 rounded-[11px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer transition-colors"
        >
          {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      )}

      <button
        type="button"
        aria-label={ariaLabel || (isAr ? 'اختر التاريخ' : 'Pick date')}
        aria-expanded={open}
        onClick={() => {
          setViewMonth(parseDateParts(value || resolvedToday));
          setOpen((prev) => !prev);
        }}
        className="h-10 px-3.5 rounded-[12px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-2 cursor-pointer transition-colors"
      >
        <Calendar className="w-3.5 h-3.5 text-[var(--color-primary-ink)] shrink-0" />
        <span className="whitespace-nowrap">{formatDateLabel(value || resolvedToday, locale, resolvedToday)}</span>
      </button>

      {showStepButtons && (
        <button
          type="button"
          onClick={() => onChange(addDaysToDateKey(value || resolvedToday, 1))}
          aria-label={isAr ? 'اليوم التالي' : 'Next day'}
          className="h-10 w-8 rounded-[11px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer transition-colors"
        >
          {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel || (isAr ? 'تقويم التاريخ' : 'Date calendar')}
          className="absolute top-full start-0 mt-2 z-50 w-[308px] rounded-[20px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] p-3.5 space-y-3"
        >
          {/* Quick day pills */}
          <div className="flex flex-wrap gap-1.5">
            {quickDays.map((qd) => {
              const active = value === qd.key;
              return (
                <button
                  key={qd.key}
                  type="button"
                  onClick={() => {
                    onChange(qd.key);
                    setOpen(false);
                  }}
                  className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--color-ink)] text-[var(--color-white)]'
                      : 'bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {qd.label}
                </button>
              );
            })}
          </div>

          {/* Month nav */}
          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="w-7 h-7 rounded-[9px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] flex items-center justify-center text-[var(--color-ink)] cursor-pointer"
              aria-label={isAr ? 'الشهر السابق' : 'Previous month'}
            >
              {isAr ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            </button>
            <span className="text-xs font-extrabold text-[var(--color-ink)]">{monthLabel}</span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="w-7 h-7 rounded-[9px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] flex items-center justify-center text-[var(--color-ink)] cursor-pointer"
              aria-label={isAr ? 'الشهر التالي' : 'Next month'}
            >
              {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Weekday headers (Sat..Fri) */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {headers.map((h) => (
              <span key={h} className="text-[10px] font-bold text-[var(--color-ink-muted)] py-0.5">
                {h}
              </span>
            ))}
          </div>

          {/* 42-cell month grid */}
          <div className="grid grid-cols-7 gap-1">
            {grid.map((cell) => {
              const isSelected = cell.dateKey === value;
              const isToday = cell.dateKey === resolvedToday;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => {
                    onChange(cell.dateKey);
                    setOpen(false);
                  }}
                  className={`h-8 rounded-[9px] text-[11.5px] font-bold tabular-nums cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-2xs'
                      : isToday
                        ? 'bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)] ring-1 ring-[var(--color-primary)]/40'
                        : cell.inMonth
                          ? 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
                          : 'text-[var(--color-ink-muted)]/45 hover:bg-[var(--color-surface)]'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES_5 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const MINUTES_15 = [0, 15, 30, 45];
const CLINIC_TIME_PRESETS = [
  '10:00',
  '14:00',
  '15:00',
  '16:00',
  '18:00',
  '21:00',
  '22:00',
  '00:00',
  '01:00',
  '02:00',
];

export function TimePicker({
  value,
  onChange,
  locale,
  minuteStep = 5,
  ariaLabel,
  className = '',
}: {
  value: string;
  onChange: (hhmm: string) => void;
  locale: Locale;
  minuteStep?: 5 | 15;
  ariaLabel?: string;
  className?: string;
}) {
  const isAr = locale === 'ar';
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  useDismissPopover(open, containerRef, () => setOpen(false));

  const parsed = useMemo(() => parseHHMM(value), [value]);
  const minutesList = minuteStep === 15 ? MINUTES_15 : MINUTES_5;

  const setHour = (h12: number) => onChange(toHHMM(h12, parsed.minute, parsed.period));
  const setMin = (m: number) => onChange(toHHMM(parsed.hour12, m, parsed.period));
  const setPeriod = (p: 'AM' | 'PM') => onChange(toHHMM(parsed.hour12, parsed.minute, p));

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel || (isAr ? 'اختر الوقت' : 'Pick time')}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full h-10 px-3 rounded-[12px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Clock className="w-3.5 h-3.5 text-[var(--color-primary-ink)] shrink-0" />
          <span className="tabular-nums">{formatTime12h(value, locale)}</span>
        </span>
        <span className="text-[10px] font-mono text-[var(--color-ink-muted)] shrink-0">{value}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel || (isAr ? 'منتقي الساعة والدقائق' : 'Hour & Minute Picker')}
          className="absolute top-full start-0 mt-2 z-50 w-[296px] rounded-[20px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] p-3.5 space-y-3"
        >
          {/* Live Time Header + AM/PM Switch */}
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-extrabold text-[var(--color-ink)] tabular-nums">
              {formatTime12h(value, locale)}
            </div>
            <div className="inline-flex p-0.5 rounded-[10px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]">
              {(['AM', 'PM'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-bold cursor-pointer transition-colors ${
                    parsed.period === p
                      ? 'bg-[var(--color-ink)] text-[var(--color-white)]'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {isAr ? (p === 'AM' ? 'صباحاً (ص)' : 'مساءً (م)') : p}
                </button>
              ))}
            </div>
          </div>

          {/* Hour Grid (1..12) */}
          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
              {isAr ? 'الساعة' : 'Hour'}
            </div>
            <div className="grid grid-cols-6 gap-1">
              {HOURS_12.map((h) => {
                const active = parsed.hour12 === h;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHour(h)}
                    className={`h-8 rounded-[9px] text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                        : 'bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 text-[var(--color-ink)]'
                    }`}
                  >
                    {h}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Minute Grid (5-min steps) */}
          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
              {isAr ? 'الدقائق' : 'Minutes'}
            </div>
            <div className="grid grid-cols-4 gap-1">
              {minutesList.map((m) => {
                const active = parsed.minute === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMin(m)}
                    className={`h-7 rounded-[8px] text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--color-ink)] text-[var(--color-white)]'
                        : 'bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 text-[var(--color-ink)]'
                    }`}
                  >
                    :{String(m).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Clinic Presets + Done */}
          <div className="pt-2 border-t border-[var(--color-border-grid)] space-y-2">
            <div className="flex flex-wrap gap-1">
              {CLINIC_TIME_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    onChange(preset);
                    setOpen(false);
                  }}
                  className="px-2 py-0.5 rounded-[7px] bg-[var(--color-surface)] hover:bg-[var(--color-brand-teal-soft)] text-[10px] font-bold text-[var(--color-ink-muted)] hover:text-[var(--color-primary-ink)] cursor-pointer"
                >
                  {formatTime12h(preset, locale)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="w-full h-8 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer"
            >
              {isAr ? 'تم' : 'Done'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
