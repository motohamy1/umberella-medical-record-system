'use client';

import React, { useEffect, useState } from 'react';
import { OverlaySheet } from '@/components/overlays/OverlaySheet';
import {
  bookSmartTimelineSlotAction,
  previewPatientCycleStepAction,
} from '@/data/actions';
import type { Patient } from '@/data/types';
import type {
  ClinicConfig,
  DayBlockKind,
  PaymentStatus,
  RegistrationHubSnapshot,
  ResolvedCycleStep,
  VisitCycleTrack,
} from '@/modules/registration/types';
import { getDictionary, type Locale } from '@/i18n';
import { Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';

export interface SmartBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  clinic: ClinicConfig;
  tracks: VisitCycleTrack[];
  patients: Patient[];
  initialHourSlot: number;
  initialStartMin?: number;
  locale: Locale;
  onBooked: (snapshot: RegistrationHubSnapshot) => void;
}

export function SmartBookingModal({
  isOpen,
  onClose,
  clinic,
  tracks,
  patients,
  initialHourSlot,
  initialStartMin,
  locale,
  onBooked,
}: SmartBookingModalProps) {
  const dict = getDictionary(locale);
  const reg = dict.registration;

  const [kind, setKind] = useState<DayBlockKind>('cycle_step');
  const [patientId, setPatientId] = useState<string>(() => patients[0]?.id || '');
  const [customName, setCustomName] = useState<string>('');
  const [trackId, setTrackId] = useState<string>(
    () => tracks.find((t) => t.isDefault)?.id || tracks[0]?.id || ''
  );
  const [hourSlot, setHourSlot] = useState<number>(initialHourSlot);
  const [durationMin, setDurationMin] = useState<number>(15);
  const [feeEgp, setFeeEgp] = useState<number>(450);
  const [arrivedNow, setArrivedNow] = useState<boolean>(false);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid');
  const [notes, setNotes] = useState<string>('');
  const [resolvedCycle, setResolvedCycle] = useState<ResolvedCycleStep | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (kind !== 'cycle_step' || !patientId || !trackId) {
      return;
    }
    previewPatientCycleStepAction(patientId, trackId).then((res) => {
      if (cancelled || !res.success || !res.data) return;
      setResolvedCycle(res.data);
      setDurationMin(res.data.step.durationMin);
      setFeeEgp(res.data.step.feeEgp);
      setPaymentStatus(res.data.step.feeEgp === 0 ? 'free_followup' : 'unpaid');
    });
    return () => {
      cancelled = true;
    };
  }, [kind, patientId, trackId]);

  const handleKindChange = (nextKind: DayBlockKind) => {
    setKind(nextKind);
    setErrorMsg(null);
    if (nextKind !== 'cycle_step') {
      setResolvedCycle(null);
    }
    if (nextKind === 'urgent') {
      setDurationMin(15);
      setFeeEgp(650);
      setPaymentStatus('paid_cash');
    } else if (nextKind === 'medical_rep') {
      setDurationMin(5);
      setFeeEgp(0);
      setPaymentStatus('free_followup');
    } else if (nextKind === 'break') {
      setDurationMin(15);
      setFeeEgp(0);
      setPaymentStatus('free_followup');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);

    const res = await bookSmartTimelineSlotAction({
      clinicId: clinic.id,
      hourSlot,
      startMin: initialStartMin,
      kind,
      patientId: kind === 'cycle_step' || kind === 'urgent' ? patientId || null : null,
      patientName: customName.trim() || undefined,
      trackId: kind === 'cycle_step' ? trackId : undefined,
      customDurationMin: durationMin,
      customFeeEgp: feeEgp,
      paymentStatus,
      notes: notes.trim() || undefined,
      arrivedNow,
    });

    setIsSubmitting(false);
    if (res.success && res.data) {
      onBooked(res.data.snapshot);
      onClose();
    } else {
      setErrorMsg(res.error || 'Booking failed');
    }
  };

  const hours: number[] = [];
  for (let h = clinic.startHour; h <= clinic.endHour; h++) {
    hours.push(h);
  }

  return (
    <OverlaySheet isOpen={isOpen} onClose={onClose} title={reg.newBooking}>
      <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto pr-1">
        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--color-status-critical)]/15 border border-[var(--color-status-critical)] text-xs text-[var(--color-ink)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Booking Kind Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { id: 'cycle_step', label: locale === 'ar' ? 'كشف / متابعة' : 'Care Cycle' },
              { id: 'urgent', label: reg.urgentBadge },
              { id: 'medical_rep', label: reg.medRepBadge },
              { id: 'break', label: reg.breakStatus },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleKindChange(item.id)}
              className={`px-3 py-2 rounded-[var(--radius-pill)] text-xs font-bold transition-all cursor-pointer border ${
                kind === item.id
                  ? 'bg-[var(--color-ink)] text-[var(--color-white)] border-[var(--color-ink)]'
                  : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-ink-soft)]/30 hover:bg-[var(--color-white)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Patient Selector for Cycle or Urgent */}
        {(kind === 'cycle_step' || kind === 'urgent') && (
          <div>
            <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1">
              {locale === 'ar' ? 'اختر المريض أو التابع' : 'Patient or Dependent'}
            </label>
            <select
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.mrn}){p.guardianName ? ` · ${reg.dependentBadge.replace('{name}', p.guardianName)}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Custom label for Break or Med Rep */}
        {(kind === 'break' || kind === 'medical_rep') && (
          <div>
            <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1">
              {kind === 'break'
                ? locale === 'ar'
                  ? 'سبب الاستراحة (مثلاً: صلاة العشاء)'
                  : 'Break Label'
                : locale === 'ar'
                ? 'اسم المندوب والشركة'
                : 'Medical Rep / Company'}
            </label>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={
                kind === 'break'
                  ? locale === 'ar'
                    ? 'استراحة صلاة المغرب'
                    : 'Maghrib Prayer Break'
                  : 'Medical Rep · Pharma'
              }
              className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
            />
          </div>
        )}

        {/* Care Cycle Track + Auto-Resolved Step */}
        {kind === 'cycle_step' && (
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1">
                {reg.visitCyclesBtn}
              </label>
              <select
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
              >
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {locale === 'ar' ? t.nameAr : t.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {resolvedCycle && (
              <div className="p-3 rounded-[var(--radius-lg)] bg-[var(--color-accent)]/30 border border-[var(--color-ink)]/20 text-xs space-y-1">
                <div className="flex items-center justify-between font-bold text-[var(--color-ink)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{reg.cycleAutoResolved}</span>
                  </span>
                  <span className="font-mono text-[11px]">
                    {resolvedCycle.step.index + 1}/{resolvedCycle.totalStepsInTrack}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[var(--color-ink)]">
                  <span className="font-bold">
                    {locale === 'ar' ? resolvedCycle.step.labelAr : resolvedCycle.step.labelEn}
                  </span>
                  <span className="font-mono font-bold">
                    {resolvedCycle.step.durationMin}m ·{' '}
                    {resolvedCycle.isFreeFollowup ? reg.freeFollowup : `${resolvedCycle.step.feeEgp} EGP`}
                  </span>
                </div>
                {resolvedCycle.expiredWindowReset && (
                  <p className="text-[11px] text-[var(--color-status-warning)] font-semibold">
                    {reg.cycleExpiredNotice}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Hour Wave, Duration & Cash Fee */}
        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1">
              {reg.hourWaveLabel}
            </label>
            <select
              value={hourSlot}
              onChange={(e) => setHourSlot(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
            >
              {hours.map((h) => (
                <option key={h} value={h}>
                  {h > 12 ? `${h - 12}:00 PM` : `${h}:00`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1">
              {locale === 'ar' ? 'المدة (دقيقة)' : 'Minutes'}
            </label>
            <input
              type="number"
              min={5}
              max={120}
              step={5}
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1">
              {locale === 'ar' ? 'القيمة (ج.م)' : 'Fee (EGP)'}
            </label>
            <input
              type="number"
              min={0}
              step={50}
              value={feeEgp}
              onChange={(e) => setFeeEgp(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
            />
          </div>
        </div>

        {/* Check-in now + Cash status */}
        {kind !== 'break' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)] cursor-pointer bg-[var(--color-surface)] px-3 py-2 rounded-[var(--radius-pill)]">
              <input
                type="checkbox"
                checked={arrivedNow}
                onChange={(e) => setArrivedNow(e.target.checked)}
                className="rounded"
              />
              <span>{reg.confirmArrival}</span>
            </label>

            <select
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
              className="px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
            >
              <option value="unpaid">{reg.unpaid}</option>
              <option value="paid_cash">{reg.paidCash}</option>
              <option value="paid_wallet">{reg.paidWallet}</option>
              <option value="free_followup">{reg.freeFollowup}</option>
            </select>
          </div>
        )}

        <div>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={locale === 'ar' ? 'ملاحظة سريعة للعيادة (اختياري)...' : 'Quick clinic note (optional)...'}
            className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--color-ink-soft)]/20">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-semibold text-[var(--color-ink)] cursor-pointer"
          >
            {dict.common.cancel}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isSubmitting ? dict.common.loading : dict.common.save}</span>
          </button>
        </div>
      </form>
    </OverlaySheet>
  );
}
