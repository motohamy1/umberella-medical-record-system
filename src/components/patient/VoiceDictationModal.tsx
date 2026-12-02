'use client';

import React, { useRef, useState } from 'react';
import { Check, Mic, Sparkles, Square, X } from 'lucide-react';
import { FieldGroup, TextArea, TextInput } from '@/components/primitives/FormControls';
import {
  commitStructuredEhrDraftAction,
  extractStructuredEhrDraftAction,
} from '@/modules/ehr/actions';
import type { StructuredEhrDraft } from '@/modules/ehr/voiceDictation';

export function VoiceDictationModal({
  isOpen,
  onClose,
  patientId,
  patientName,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  patientId: string;
  patientName: string;
  onSaved: () => Promise<void> | void;
}) {
  const [notesText, setNotesText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [draft, setDraft] = useState<StructuredEhrDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  if (!isOpen) return null;

  const extract = async (payload: { text?: string; audioBase64?: string; audioMimeType?: string }) => {
    setIsExtracting(true);
    setError(null);
    const res = await extractStructuredEhrDraftAction({ ...payload, locale: 'ar' });
    setIsExtracting(false);
    if (res.success && res.data) {
      setDraft(res.data);
    } else {
      setError(res.error || 'Could not structure dictation');
    }
  };

  const toggleRecording = async () => {
    if (isRecording) {
      recorderRef.current?.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
      setRecordingSec(0);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const b64 = String(reader.result || '').split(',')[1];
          if (b64) extract({ audioBase64: b64, audioMimeType: blob.type || 'audio/webm' });
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = rec;
      rec.start();
      setIsRecording(true);
      setRecordingSec(0);
      timerRef.current = setInterval(() => setRecordingSec((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission denied');
    }
  };

  const handleSave = async () => {
    if (!draft) return;
    setIsSaving(true);
    setError(null);
    const res = await commitStructuredEhrDraftAction({ patientId, draft });
    setIsSaving(false);
    if (res.success) {
      await onSaved();
      setDraft(null);
      setNotesText('');
      onClose();
    } else {
      setError(res.error || 'Failed to save structured records');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
      <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-[24px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border-grid)] pb-3">
          <div>
            <h2 className="text-base font-bold text-[var(--color-ink)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--color-primary-ink)]" />
              <span>AI Voice-to-EHR Dictation</span>
            </h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">
              Speak naturally in Arabic or English for {patientName}. Review every parsed field before saving.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--color-surface)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step 1: Record or Type */}
        <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border-grid)] space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isExtracting}
              onClick={toggleRecording}
              className={`px-4 py-2.5 rounded-[12px] text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                isRecording
                  ? 'bg-[var(--color-brand-coral)] text-[var(--color-on-primary)] animate-pulse'
                  : 'bg-[var(--color-ink)] text-[var(--color-white)]'
              }`}
            >
              {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-4 h-4" />}
              <span>{isRecording ? `Stop Recording (${recordingSec}s)` : 'Record Voice Note'}</span>
            </button>
            <span className="text-[11px] text-[var(--color-ink-muted)]">
              or type/paste clinical dictation below
            </span>
          </div>

          <TextArea
            rows={3}
            value={notesText}
            onChange={(e) => setNotesText(e.target.value)}
            placeholder="e.g., المريض ضغطه 130/85، عنده حساسية من البنسلين، هنبدأ علاج Augmentin 1g مرتين يومياً..."
          />

          <button
            type="button"
            disabled={isExtracting || !notesText.trim()}
            onClick={() => extract({ text: notesText })}
            className="px-4 py-2 rounded-[10px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer disabled:opacity-40"
          >
            {isExtracting ? 'Parsing Clinical Fields…' : 'Parse into Patient Record Fields'}
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-[12px] bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Step 2: Structured Review Sheet */}
        {draft && (
          <div className="space-y-4 border-t border-[var(--color-border-grid)] pt-4">
            <div className="text-xs font-bold text-[var(--color-primary-ink)]">
              Parsed EHR Preview — Verify before saving:
            </div>

            {draft.visit && (
              <div className="p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2.5">
                <div className="text-[11px] font-bold uppercase text-[var(--color-ink-muted)]">Visit Note</div>
                <FieldGroup label="Title">
                  <TextInput
                    value={draft.visit.title}
                    onChange={(e) =>
                      setDraft({ ...draft, visit: { ...draft.visit!, title: e.target.value } })
                    }
                  />
                </FieldGroup>
                <FieldGroup label="Notes">
                  <TextArea
                    rows={2}
                    value={draft.visit.notes}
                    onChange={(e) =>
                      setDraft({ ...draft, visit: { ...draft.visit!, notes: e.target.value } })
                    }
                  />
                </FieldGroup>
              </div>
            )}

            {draft.vitals.length > 0 && (
              <div className="p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-1.5 text-xs">
                <div className="text-[11px] font-bold uppercase text-[var(--color-ink-muted)]">Vitals ({draft.vitals.length})</div>
                {draft.vitals.map((v, i) => (
                  <div key={i} className="font-mono font-semibold text-[var(--color-ink)]">
                    {v.metric}: {v.value} {v.unit}
                  </div>
                ))}
              </div>
            )}

            {draft.medications.length > 0 && (
              <div className="p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-1.5 text-xs">
                <div className="text-[11px] font-bold uppercase text-[var(--color-ink-muted)]">Medications ({draft.medications.length})</div>
                {draft.medications.map((m, i) => (
                  <div key={i} className="font-semibold text-[var(--color-ink)]">
                    {m.name} {m.strength} · {m.dosesPerDay}x/day · {m.instructions}
                  </div>
                ))}
              </div>
            )}

            {draft.labs.length > 0 && (
              <div className="p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-1.5 text-xs">
                <div className="text-[11px] font-bold uppercase text-[var(--color-ink-muted)]">Labs ({draft.labs.length})</div>
                {draft.labs.map((l, i) => (
                  <div key={i} className="font-semibold text-[var(--color-ink)]">
                    {l.testName}: {l.value} {l.unit} ({l.status})
                  </div>
                ))}
              </div>
            )}

            {draft.allergies.length > 0 && (
              <div className="p-3.5 rounded-[14px] bg-[var(--color-status-critical-soft)] border border-[var(--color-status-critical-border)] space-y-1 text-xs">
                <div className="text-[11px] font-bold uppercase text-[var(--color-status-critical-ink)]">
                  Allergies ({draft.allergies.length})
                </div>
                {draft.allergies.map((a, i) => (
                  <div key={i} className="font-bold text-[var(--color-ink)]">
                    {a.substance} ({a.severity})
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="px-4 py-2 rounded-[10px] bg-[var(--color-surface)] text-xs font-bold cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSave}
                className="px-5 py-2.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isSaving ? 'Saving…' : 'Save All to Patient Folder'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
