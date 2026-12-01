'use client';

import React, { useState } from 'react';
import { OverlaySheet } from '@/components/overlays/OverlaySheet';
import { upsertVisitCycleTrackAction } from '@/data/actions';
import type {
  ClinicConfig,
  RegistrationHubSnapshot,
  VisitCycleStep,
  VisitCycleTrack,
} from '@/modules/registration/types';
import { getDictionary, type Locale } from '@/i18n';
import { Plus, Trash2, Check, Layers } from 'lucide-react';

export interface VisitCyclesModalProps {
  isOpen: boolean;
  onClose: () => void;
  clinic: ClinicConfig;
  tracks: VisitCycleTrack[];
  locale: Locale;
  onSaved: (snapshot: RegistrationHubSnapshot) => void;
}

export function VisitCyclesModal({
  isOpen,
  onClose,
  clinic,
  tracks,
  locale,
  onSaved,
}: VisitCyclesModalProps) {
  const dict = getDictionary(locale);
  const reg = dict.registration;

  const [selectedTrackId, setSelectedTrackId] = useState<string>(tracks[0]?.id || 'new');
  const activeTrack = tracks.find((t) => t.id === selectedTrackId);

  const [nameEn, setNameEn] = useState(activeTrack?.nameEn || 'Custom Care Cycle');
  const [nameAr, setNameAr] = useState(activeTrack?.nameAr || 'مسار كشف مخصص');
  const [steps, setSteps] = useState<VisitCycleStep[]>(
    activeTrack?.steps || [
      { index: 0, labelEn: 'Initial Consultation', labelAr: 'كشف جديد', durationMin: 15, feeEgp: 500, maxDaysWindow: null },
      { index: 1, labelEn: 'Follow-up 1', labelAr: 'إعادة 1', durationMin: 10, feeEgp: 0, maxDaysWindow: 14 },
    ]
  );
  const [isSaving, setIsSaving] = useState(false);

  const loadTrackIntoEditor = (t: VisitCycleTrack | 'new') => {
    if (t === 'new') {
      setSelectedTrackId('new');
      setNameEn('New Custom Cycle');
      setNameAr('مسار جديد مخصص');
      setSteps([
        { index: 0, labelEn: 'Consultation', labelAr: 'كشف', durationMin: 15, feeEgp: 500, maxDaysWindow: null },
        { index: 1, labelEn: 'Follow-up 1', labelAr: 'إعادة 1', durationMin: 10, feeEgp: 0, maxDaysWindow: 21 },
      ]);
      return;
    }
    setSelectedTrackId(t.id);
    setNameEn(t.nameEn);
    setNameAr(t.nameAr);
    setSteps(t.steps.map((s) => ({ ...s })));
  };

  const addStep = () => {
    const nextIdx = steps.length;
    setSteps((prev) => [
      ...prev,
      {
        index: nextIdx,
        labelEn: `Follow-up ${nextIdx}`,
        labelAr: `إعادة ${nextIdx}`,
        durationMin: 10,
        feeEgp: 0,
        maxDaysWindow: 30,
      },
    ]);
  };

  const updateStep = (idx: number, patch: Partial<VisitCycleStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeStep = (idx: number) => {
    if (steps.length <= 1) return;
    setSteps((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, index: i })));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    const res = await upsertVisitCycleTrackAction({
      id: selectedTrackId === 'new' ? undefined : selectedTrackId,
      clinicId: clinic.id,
      nameEn,
      nameAr,
      steps,
      isDefault: activeTrack?.isDefault ?? false,
    });
    setIsSaving(false);
    if (res.success && res.data) {
      onSaved(res.data);
      onClose();
    }
  };

  return (
    <OverlaySheet isOpen={isOpen} onClose={onClose} title={reg.visitCyclesBtn}>
      <form onSubmit={handleSave} className="space-y-4 overflow-y-auto pr-1">
        {/* Existing Tracks Selector */}
        <div className="flex flex-wrap gap-1.5">
          {tracks.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => loadTrackIntoEditor(t)}
              className={`px-3 py-1.5 rounded-[var(--radius-pill)] text-xs font-semibold border cursor-pointer transition-all ${
                selectedTrackId === t.id
                  ? 'bg-[var(--color-ink)] text-[var(--color-white)] border-[var(--color-ink)]'
                  : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-ink-soft)]/30'
              }`}
            >
              {locale === 'ar' ? t.nameAr : t.nameEn}
            </button>
          ))}
          <button
            type="button"
            onClick={() => loadTrackIntoEditor('new')}
            className="px-3 py-1.5 rounded-[var(--radius-pill)] text-xs font-bold bg-[var(--color-accent)] text-[var(--color-ink)] inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{locale === 'ar' ? 'مسار جديد' : 'New Track'}</span>
          </button>
        </div>

        {/* Track Titles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--color-ink-muted)] mb-1">
              {locale === 'ar' ? 'اسم المسار (عربي)' : 'Track Name (Arabic)'}
            </label>
            <input
              type="text"
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              className="w-full px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
              required
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--color-ink-muted)] mb-1">
              {locale === 'ar' ? 'اسم المسار (إنجليزي)' : 'Track Name (English)'}
            </label>
            <input
              type="text"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)]"
              required
            />
          </div>
        </div>

        {/* Sequential Steps */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              <span>
                {locale === 'ar'
                  ? 'تسلسل الخطوات التلقائي (ثم يبدأ دورة جديدة)'
                  : 'Sequential Cycle Steps (loops back to Step 1)'}
              </span>
            </span>
            <button
              type="button"
              onClick={addStep}
              className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-white)] border border-[var(--color-ink-soft)]/30 text-[11px] font-bold text-[var(--color-ink)] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>{locale === 'ar' ? 'إضافة خطوة' : 'Add Step'}</span>
            </button>
          </div>

          <div className="space-y-2">
            {steps.map((step, idx) => (
              <div
                key={idx}
                className="p-3 rounded-[var(--radius-lg)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/25 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono font-bold text-[var(--color-ink)]">
                    #{idx + 1} {idx === 0 ? (locale === 'ar' ? '(بداية الدورة)' : '(Cycle Start)') : ''}
                  </span>
                  {steps.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      className="text-[var(--color-status-critical-ink)] hover:opacity-80 cursor-pointer"
                      aria-label="Remove step"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={step.labelAr}
                    onChange={(e) => updateStep(idx, { labelAr: e.target.value })}
                    placeholder="الاسم بالعربي"
                    className="px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/25 text-xs"
                  />
                  <input
                    type="text"
                    value={step.labelEn}
                    onChange={(e) => updateStep(idx, { labelEn: e.target.value })}
                    placeholder="English label"
                    className="px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/25 text-xs"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <label className="block">
                    <span className="text-[var(--color-ink-muted)] block mb-0.5">
                      {locale === 'ar' ? 'المدة (د)' : 'Min'}
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      step={5}
                      value={step.durationMin}
                      onChange={(e) => updateStep(idx, { durationMin: Number(e.target.value) })}
                      className="w-full px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/25 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[var(--color-ink-muted)] block mb-0.5">
                      {locale === 'ar' ? 'السعر (ج.م)' : 'EGP'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={step.feeEgp}
                      onChange={(e) => updateStep(idx, { feeEgp: Number(e.target.value) })}
                      className="w-full px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/25 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[var(--color-ink-muted)] block mb-0.5">
                      {locale === 'ar' ? 'مهلة (يوم)' : 'Max Days'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={step.maxDaysWindow ?? ''}
                      placeholder="∞"
                      onChange={(e) =>
                        updateStep(idx, {
                          maxDaysWindow: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className="w-full px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-ink-soft)]/25 text-xs"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-[var(--color-ink-soft)]/20">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-semibold text-[var(--color-ink)] cursor-pointer"
          >
            {dict.common.cancel}
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isSaving ? dict.common.loading : dict.common.save}</span>
          </button>
        </div>
      </form>
    </OverlaySheet>
  );
}
