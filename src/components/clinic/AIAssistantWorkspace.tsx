'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ClinicInsightsCard } from './ClinicInsightsCard';
import { TextInput } from '@/components/primitives/FormControls';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { fetchClinicConfigAction } from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  applyCopilotOperationsAction,
  planStaffCopilotTurnAction,
} from '@/modules/ai-copilot/actions';
import type { CopilotOperation, CopilotProposal } from '@/modules/ai-copilot/schemas';
import { simulateBotTurnAction } from '@/modules/bot/actions';
import type { QuickReplyButton } from '@/modules/channels/types';
import type { Locale } from '@/i18n';
import {
  Bot,
  Check,
  Mic,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';

interface CopilotTurn {
  id: string;
  sender: 'staff' | 'ai';
  text: string;
  proposal?: CopilotProposal;
  applied?: boolean;
  appliedMessages?: string[];
}

export function AIAssistantWorkspace({
  locale,
  canCustomizeClinicRules = true,
  onClinicMutated,
}: {
  locale: Locale;
  canCustomizeClinicRules?: boolean;
  onClinicMutated?: () => void;
}) {
  const isAr = locale === 'ar';
  const [config, setConfig] = useState<ClinicConfigurationSnapshot | null>(null);
  const [turns, setTurns] = useState<CopilotTurn[]>([]);
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Quiet optional "Test WhatsApp Bot" modal
  const [isSimOpen, setIsSimOpen] = useState(false);
  const [simInput, setSimInput] = useState('');
  const [simChatId] = useState(() => `preview-${Date.now()}`);
  const [simTurns, setSimTurns] = useState<
    Array<{ id: string; sender: 'user' | 'bot'; text: string; buttons?: QuickReplyButton[] }>
  >([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetchClinicConfigAction().then((res) => {
      if (res.success && res.data) setConfig(res.data);
    });
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const orgId = config?.organization.id || '';

  const submitToCopilot = async (opts: { text?: string; audioBase64?: string; audioMimeType?: string }) => {
    if (!orgId || isBusy) return;
    const displayLabel = opts.text?.trim() || (isAr ? 'رسالة صوتية' : 'Voice Note');
    setIsBusy(true);
    setError(null);
    setInput('');
    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, sender: 'staff', text: displayLabel }]);

    const res = await planStaffCopilotTurnAction({
      orgId,
      text: opts.text,
      audioBase64: opts.audioBase64,
      audioMimeType: opts.audioMimeType,
      locale,
    });
    setIsBusy(false);

    if (res.success && res.data) {
      const proposal = res.data;
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'ai',
          text: isAr ? proposal.replyAr : proposal.replyEn,
          proposal,
        },
      ]);

      // Read-only brief executes immediately
      if (!proposal.requiresConfirmation && proposal.operations.length > 0) {
        const applied = await applyCopilotOperationsAction({
          orgId,
          operations: proposal.operations,
        });
        if (applied.success && applied.data) {
          const msgs = isAr ? applied.data.messagesAr : applied.data.messagesEn;
          if (msgs.length > 0) {
            setTurns((prev) =>
              prev.map((t, i) => (i === prev.length - 1 ? { ...t, applied: true, appliedMessages: msgs } : t))
            );
          }
        }
      }
    } else {
      setError(res.error || 'AI Assistant could not process request');
    }
  };

  const handleApplyProposal = async (turnId: string, operations: CopilotOperation[]) => {
    if (!orgId || isBusy) return;
    setIsBusy(true);
    const res = await applyCopilotOperationsAction({ orgId, operations });
    setIsBusy(false);
    if (res.success && res.data) {
      const msgs = isAr ? res.data.messagesAr : res.data.messagesEn;
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, applied: true, appliedMessages: msgs } : t))
      );
      onClinicMutated?.();
    } else {
      setError(res.error || 'Failed to apply changes');
    }
  };

  const toggleVoiceRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
      setRecordingSec(0);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const b64 = String(reader.result || '').split(',')[1];
          if (b64) {
            submitToCopilot({ audioBase64: b64, audioMimeType: blob.type || 'audio/webm' });
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      timerRef.current = setInterval(() => setRecordingSec((s) => s + 1), 1000);
    } catch {
      setError(isAr ? 'تعذر الوصول للميكروفون' : 'Microphone access was denied');
    }
  };

  const sendSim = async (text: string, callbackData?: string) => {
    if (!orgId || !text.trim()) return;
    setSimTurns((prev) => [...prev, { id: `su-${Date.now()}`, sender: 'user', text }]);
    setSimInput('');
    const res = await simulateBotTurnAction({
      orgId,
      chatId: simChatId,
      senderName: isAr ? 'تجربة مريض' : 'Patient Preview',
      senderPhone: '01009998877',
      text,
      callbackData: callbackData ?? null,
    });
    if (res.success && res.data?.reply) {
      setSimTurns((prev) => [
        ...prev,
        {
          id: `sb-${Date.now()}`,
          sender: 'bot',
          text: res.data!.reply!.text,
          buttons: res.data!.reply!.buttons,
        },
      ]);
    }
  };

  if (!config) {
    return <LoadingSkeleton />;
  }

  const starterChips = isAr
    ? [
        ...(canCustomizeClinicRules
          ? [
              'خلي الإعادة بـ 150 جنيه، وخصص 2 مكان احتياطي للطوارئ',
              'شغل يوم الخميس بالدور من 6 لـ 10 مساءً',
            ]
          : []),
        'حصل ظرف وهتأخر 30 دقيقة النهارده، رحّل المواعيد وبلغ المرضى',
        'حط استراحة ربع ساعة الساعة 8',
        'لخّصلي جدول النهارده',
      ]
    : [
        ...(canCustomizeClinicRules
          ? [
              'Set follow-up fee to 150 EGP and reserve 2 urgent slots',
              'Set Thursday to Queue mode 6 PM to 10 PM',
            ]
          : []),
        'Running 30 min late today, shift appointments and notify patients',
        'Insert a 15m break at 8 PM',
        "Summarize today's clinic schedule",
      ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Main Copilot Workspace */}
      <section className="lg:col-span-8 rounded-[var(--radius-card)] glass-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-grid)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[14px] glass-dark text-[var(--color-primary)] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-[var(--color-ink)]">
                {isAr ? 'المساعد الذكي لإدارة وتخصيص العيادة' : 'Clinic AI Architect & Copilot'}
              </h1>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {isAr
                  ? 'اكتب أو سجّل فويس بالمصري لتعديل الجدول، تخصيص نظام العيادة، أو إبلاغ المرضى بأي تغيير.'
                  : 'Speak or write in plain language to customize clinic rules, adapt today’s timeline, or broadcast updates.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsSimOpen(true)}
            className="px-3.5 py-1.5 rounded-[var(--radius-pill)] pill-bevel hover:bg-[var(--color-white)] hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,background-color,box-shadow] duration-150 ease-out text-xs font-bold text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5 text-[var(--color-primary-ink)]" />
            <span>{isAr ? 'معاينة بوت المريض' : 'Preview Patient Bot'}</span>
          </button>
        </div>

        {/* Starter Chips */}
        <div className="flex flex-wrap gap-2">
          {starterChips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={isBusy}
              onClick={() => submitToCopilot({ text: chip })}
              className="px-3.5 py-1.5 rounded-[var(--radius-pill)] pill-bevel hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] text-xs font-semibold text-[var(--color-ink)] cursor-pointer transition-[transform,box-shadow] duration-150 ease-out text-start"
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Conversation Feed */}
        <div className="min-h-[280px] max-h-[440px] overflow-y-auto space-y-3 p-4 rounded-[18px] surface-recessed">
          {turns.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-xs text-[var(--color-ink-muted)]">
              <Sparkles className="w-6 h-6 mx-auto text-[var(--color-brand-lilac-deep)]" />
              <p className="font-semibold text-[var(--color-ink)]">
                {isAr ? 'احكيلي نظام عيادتك أو أي ظرف طارئ حصل دلوقتي' : 'Tell me how you want your clinic to run today'}
              </p>
              <p>
                {isAr
                  ? 'كل تعديل بيظهر في بطاقة معاينة قبل التنفيذ الفعلي على الجدول والمرضى.'
                  : 'Every change appears in a preview card before touching your live schedule.'}
              </p>
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${turn.sender === 'staff' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-[16px] p-3.5 text-xs space-y-2.5 ${
                    turn.sender === 'staff'
                      ? 'bg-[var(--color-ink)] text-[var(--color-white)]'
                      : 'bg-[var(--color-white)] text-[var(--color-ink)] border border-[var(--color-border-hairline)] shadow-2xs'
                  }`}
                >
                  {turn.proposal?.transcript && turn.sender === 'ai' && (
                    <div className="text-[11px] text-[var(--color-ink-muted)] italic border-b border-[var(--color-border-grid)] pb-1.5">
                      “{turn.proposal.transcript}”
                    </div>
                  )}
                  <div className="leading-relaxed whitespace-pre-wrap">{turn.text}</div>

                  {/* Proposed Operations Preview Card */}
                  {turn.proposal && turn.proposal.requiresConfirmation && turn.proposal.operations.length > 0 && (
                    <div className="p-3 rounded-[12px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2">
                      <div className="text-[11px] font-bold text-[var(--color-primary-ink)]">
                        {isAr ? 'معاينة التعديلات المقترحة:' : 'Proposed Clinic Updates:'}
                      </div>
                      <ul className="space-y-1 text-[11px] text-[var(--color-ink)] list-disc ps-4">
                        {(isAr ? turn.proposal.summaryBulletsAr : turn.proposal.summaryBulletsEn).map(
                          (b, i) => (
                            <li key={i}>{b}</li>
                          )
                        )}
                      </ul>
                      {!turn.applied ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApplyProposal(turn.id, turn.proposal!.operations)}
                          className="px-4 py-2 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:brightness-95 active:scale-[0.96] transition-[transform,filter] duration-150 ease-out"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تطبيق التعديلات الآن' : 'Apply Changes'}</span>
                        </button>
                      ) : (
                        <div className="p-2 rounded-[10px] bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)] text-[11px] font-bold space-y-1">
                          <div>{isAr ? '✓ تم التنفيذ بنجاح' : '✓ Applied Successfully'}</div>
                          {turn.appliedMessages?.map((m, idx) => (
                            <div key={idx} className="font-normal">{m}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {turn.applied && !turn.proposal?.requiresConfirmation && turn.appliedMessages && (
                    <div className="p-2.5 rounded-[10px] bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] text-[11px] font-semibold space-y-1">
                      {turn.appliedMessages.map((m, idx) => (
                        <div key={idx}>{m}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {error && (
          <div className="p-3 rounded-[12px] bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Input Bar with Voice Note Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) submitToCopilot({ text: input });
          }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleVoiceRecording}
            disabled={isBusy}
            className={`h-10 px-4 rounded-[var(--radius-pill)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.96] transition-[transform,background-color,box-shadow] duration-150 ease-out ${
              isRecording
                ? 'bg-[var(--color-brand-coral)] text-[var(--color-on-primary)] shadow-[var(--shadow-control)] animate-pulse'
                : 'pill-bevel text-[var(--color-ink)] hover:bg-[var(--color-white)] hover:shadow-[var(--shadow-border-hover)]'
            }`}
          >
            {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-4 h-4 text-[var(--color-status-info-ink)]" />}
            <span>
              {isRecording
                ? `${recordingSec}s`
                : isAr
                  ? 'فويس نوت'
                  : 'Voice'}
            </span>
          </button>

          <TextInput
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isAr
                ? 'اكتب أمرك أو مشكلتك في التنظيم هنا...'
                : 'Describe a rule change, emergency shift, or ask for a brief...'
            }
            disabled={isBusy || isRecording}
          />

          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="h-10 px-4 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0 active:scale-[0.96] transition-[transform,opacity,filter] duration-150 ease-out hover:brightness-95"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isAr ? 'إرسال' : 'Send'}</span>
          </button>
        </form>
      </section>

      {/* Secondary Insights Rail */}
      <aside className="lg:col-span-4 space-y-4">
        <ClinicInsightsCard orgId={orgId} locale={locale} />
      </aside>

      {/* Quiet Optional WhatsApp Patient Bot Sandbox Modal */}
      {isSimOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-lg rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--color-border-grid)] pb-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[var(--color-primary-ink)]" />
                <h2 className="text-sm font-bold text-[var(--color-ink)]">
                  {isAr ? 'تجربة محادثة المريض على واتساب' : 'Preview Patient WhatsApp Flow'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSimOpen(false)}
                className="w-8 h-8 rounded-full bg-[var(--color-surface)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-64 overflow-y-auto space-y-2 p-3 rounded-[16px] surface-recessed">
              {simTurns.map((t) => (
                <div key={t.id} className="space-y-1.5">
                  <div
                    className={`p-2.5 rounded-[12px] text-xs whitespace-pre-wrap ${
                      t.sender === 'user'
                        ? 'bg-[var(--color-ink)] text-[var(--color-white)] ms-8'
                        : 'bg-[var(--color-white)] text-[var(--color-ink)] me-8 border border-[var(--color-border-hairline)]'
                    }`}
                  >
                    {t.text}
                  </div>
                  {t.buttons && t.buttons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {t.buttons.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => sendSim(b.label, b.id)}
                          className="px-2.5 py-1 rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] text-[11px] font-bold cursor-pointer"
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendSim(simInput);
              }}
              className="flex gap-2"
            >
              <TextInput
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
                placeholder={isAr ? 'مثال: عايز أحجز كشف النهارده' : 'e.g., Book a consultation today'}
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
              >
                {isAr ? 'إرسال' : 'Send'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
