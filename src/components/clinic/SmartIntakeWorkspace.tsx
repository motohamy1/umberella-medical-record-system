'use client';

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { clsx } from 'clsx';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { getDictionary, type Locale } from '@/i18n';
import {
  INITIAL_DEMO_INTAKES,
  INTAKE_QUESTIONS,
  evaluateIntakeTriage,
} from '@/modules/questionnaire/engine';
import type {
  IntakeChatMessage,
  IntakeSubmission,
  IntakeTemplateId,
  IntakeUrgency,
} from '@/modules/questionnaire/types';
import {
  AlertTriangle,
  Bot,
  CalendarPlus,
  Check,
  Copy,
  FolderOpen,
  QrCode,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';

export interface SmartIntakeWorkspaceProps {
  locale: Locale;
  onBookInSchedule: (submission: IntakeSubmission) => void;
  onOpenPatientFolders: (submission: IntakeSubmission) => void;
}

export function SmartIntakeWorkspace({
  locale,
  onBookInSchedule,
  onOpenPatientFolders,
}: SmartIntakeWorkspaceProps) {
  const dict = getDictionary(locale);
  const p = dict.platform;

  const [templateId, setTemplateId] = useState<IntakeTemplateId>('general');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const [stepIdx, setStepIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [inputValue, setInputValue] = useState('');
  const [messages, setMessages] = useState<IntakeChatMessage[]>(() => [
    {
      id: 'init-0',
      role: 'bot',
      text: locale === 'ar' ? INTAKE_QUESTIONS[0].promptAr : INTAKE_QUESTIONS[0].promptEn,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [submissions, setSubmissions] = useState<IntakeSubmission[]>(INITIAL_DEMO_INTAKES);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const msgSeqRef = useRef(0);

  const intakeShareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/clinic?tab=intake&template=${templateId}`
      : `https://umbrella.clinic/intake?template=${templateId}`;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(intakeShareUrl, { width: 160, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [intakeShareUrl]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const resetSession = () => {
    setStepIdx(0);
    setAnswers({});
    setInputValue('');
    setMessages([
      {
        id: `init-${Date.now()}`,
        role: 'bot',
        text: locale === 'ar' ? INTAKE_QUESTIONS[0].promptAr : INTAKE_QUESTIONS[0].promptEn,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(intakeShareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleAnswer = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || stepIdx >= INTAKE_QUESTIONS.length) return;

    const currentQ = INTAKE_QUESTIONS[stepIdx];
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const nextAnswers = { ...answers, [currentQ.field]: clean };
    setAnswers(nextAnswers);
    setInputValue('');

    msgSeqRef.current += 1;
    const patientMsg: IntakeChatMessage = {
      id: `p-${msgSeqRef.current}`,
      role: 'patient',
      text: clean,
      timestamp: now,
    };

    const nextIdx = stepIdx + 1;
    if (nextIdx < INTAKE_QUESTIONS.length) {
      const nextQ = INTAKE_QUESTIONS[nextIdx];
      msgSeqRef.current += 1;
      const botMsg: IntakeChatMessage = {
        id: `b-${msgSeqRef.current}`,
        role: 'bot',
        text: locale === 'ar' ? nextQ.promptAr : nextQ.promptEn,
        timestamp: now,
      };
      setMessages((prev) => [...prev, patientMsg, botMsg]);
      setStepIdx(nextIdx);
    } else {
      const evaluated = evaluateIntakeTriage({
        templateId,
        patientName: nextAnswers.patientName || '',
        chiefComplaint: nextAnswers.chiefComplaint || '',
        duration: nextAnswers.duration || '',
        severityRaw: nextAnswers.severity || '4',
        redFlagsRaw: nextAnswers.redFlags || 'None',
        medications: nextAnswers.medications || 'None',
      });

      msgSeqRef.current += 1;
      const doneMsg: IntakeChatMessage = {
        id: `b-done-${msgSeqRef.current}`,
        role: 'bot',
        text: locale === 'ar' ? evaluated.aiSummaryAr : evaluated.aiSummaryEn,
        timestamp: now,
      };
      setMessages((prev) => [...prev, patientMsg, doneMsg]);
      setSubmissions((prev) => [evaluated, ...prev]);
      setStepIdx(nextIdx);
    }
  };

  const currentQuestion = stepIdx < INTAKE_QUESTIONS.length ? INTAKE_QUESTIONS[stepIdx] : null;
  const quickReplies = currentQuestion
    ? locale === 'ar'
      ? currentQuestion.quickRepliesAr
      : currentQuestion.quickRepliesEn
    : undefined;

  const urgencyBadge = (urgency: IntakeUrgency) => {
    if (urgency === 'urgent') {
      return {
        label: p.intakeUrgencyUrgent,
        cls: 'bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] border-[var(--color-status-critical-border)]',
      };
    }
    if (urgency === 'priority') {
      return {
        label: p.intakeUrgencyPriority,
        cls: 'bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] border-[var(--color-status-warning-border)]',
      };
    }
    return {
      label: p.intakeUrgencyRoutine,
      cls: 'bg-[var(--color-status-success-soft)] text-[var(--color-status-success-ink)] border-[var(--color-status-success-border)]',
    };
  };

  const templates: { id: IntakeTemplateId; label: string }[] = [
    { id: 'general', label: p.intakeTplGeneral },
    { id: 'obgyn', label: p.intakeTplObgyn },
    { id: 'pediatrics', label: p.intakeTplPediatrics },
    { id: 'chronic', label: p.intakeTplChronic },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* LEFT COLUMN (4 cols): Shareable Patient QR & Template Config */}
        <div className="lg:col-span-4 space-y-4">
          <ModuleCard title={p.intakeShareTitle}>
            <div className="space-y-3 mt-2">
              <div>
                <span className="text-[11px] font-bold text-[var(--color-ink-muted)] block mb-1.5">
                  {p.intakeTemplateLabel}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((tpl) => {
                    const active = templateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setTemplateId(tpl.id)}
                        className={clsx(
                          'px-3 py-1 rounded-[var(--radius-pill)] text-xs font-semibold border transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] border-[var(--color-primary)]'
                            : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-border-hairline)] hover:bg-[var(--color-white)]'
                        )}
                      >
                        {tpl.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-[var(--radius-card)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex flex-col items-center text-center gap-3">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="Patient Intake QR"
                    className="w-36 h-36 rounded-xl bg-[var(--color-white)] p-2 border border-[var(--color-border-hairline)]"
                  />
                ) : (
                  <div className="w-36 h-36 rounded-xl bg-[var(--color-white)] flex items-center justify-center border border-[var(--color-border-hairline)]">
                    <QrCode className="w-8 h-8 text-[var(--color-ink-muted)]" />
                  </div>
                )}

                <p className="text-[11px] text-[var(--color-ink-muted)] leading-relaxed">
                  {p.intakeSubtitle}
                </p>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full py-2 px-4 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? p.intakeCopied : p.intakeCopyLink}</span>
                </button>
              </div>
            </div>
          </ModuleCard>
        </div>

        {/* CENTER COLUMN (4 cols): Live Interactive Smart Intake Bot */}
        <div className="lg:col-span-4">
          <ModuleCard
            title={p.intakeTitle}
            badge={
              <button
                type="button"
                onClick={resetSession}
                className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-[11px] font-bold text-[var(--color-ink)] inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{p.intakeBotReset}</span>
              </button>
            }
          >
            <div className="flex flex-col h-[460px] mt-2">
              {/* Progress Bar */}
              <div className="flex items-center gap-1 mb-2.5">
                {INTAKE_QUESTIONS.map((q, idx) => (
                  <div
                    key={q.id}
                    className={clsx(
                      'h-1.5 flex-1 rounded-full transition-colors',
                      idx < stepIdx
                        ? 'bg-[var(--color-primary)]'
                        : idx === stepIdx
                          ? 'bg-[var(--color-accent)]'
                          : 'bg-[var(--color-border-grid)]'
                    )}
                  />
                ))}
              </div>

              {/* Chat Thread */}
              <div className="flex-1 overflow-y-auto space-y-2.5 pe-1">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={clsx(
                      'flex flex-col max-w-[88%] rounded-[var(--radius-lg)] px-3.5 py-2.5 text-xs leading-relaxed',
                      msg.role === 'bot'
                        ? 'self-start bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-[var(--color-ink)]'
                        : 'self-end ms-auto bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                    )}
                  >
                    <div className="flex items-center gap-1.5 mb-0.5 opacity-75 text-[10px] font-bold">
                      {msg.role === 'bot' && <Bot className="w-3 h-3" />}
                      <span>{msg.timestamp}</span>
                    </div>
                    <span>{msg.text}</span>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              {/* Quick Replies */}
              {quickReplies && quickReplies.length > 0 && (
                <div className="flex flex-wrap gap-1.5 py-2">
                  {quickReplies.map((qr) => (
                    <button
                      key={qr}
                      type="button"
                      onClick={() => handleAnswer(qr)}
                      className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] text-[var(--color-primary-ink)] text-[11px] font-semibold hover:bg-[var(--color-accent)] transition-colors cursor-pointer"
                    >
                      {qr}
                    </button>
                  ))}
                </div>
              )}

              {/* Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAnswer(inputValue);
                }}
                className="flex items-center gap-2 pt-2 border-t border-[var(--color-border-grid)]"
              >
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={p.intakePlaceholder}
                  disabled={!currentQuestion}
                  className="flex-1 px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs text-[var(--color-ink)] outline-none focus:ring-2 focus:ring-[var(--color-primary)] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!currentQuestion || !inputValue.trim()}
                  className="px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{p.intakeSend}</span>
                </button>
              </form>
            </div>
          </ModuleCard>
        </div>

        {/* RIGHT COLUMN (4 cols): Completed Intakes & Cross-Tab Routing */}
        <div className="lg:col-span-4">
          <ModuleCard
            title={p.intakeSubmissionsTitle}
            badge={
              <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--color-surface)] font-mono font-bold text-[var(--color-ink-muted)]">
                {submissions.length}
              </span>
            }
          >
            <div className="space-y-3 mt-2 max-h-[460px] overflow-y-auto pe-1">
              {submissions.map((sub) => {
                const badge = urgencyBadge(sub.urgency);
                return (
                  <div
                    key={sub.id}
                    className="p-3.5 rounded-[var(--radius-card)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-sm text-[var(--color-ink)]">{sub.patientName}</h4>
                        <span className="text-[11px] text-[var(--color-ink-muted)] font-mono">
                          {sub.submittedAt} · {sub.recommendedDurationMin} min
                        </span>
                      </div>
                      <span
                        className={clsx(
                          'px-2 py-0.5 rounded-[var(--radius-pill)] text-[10px] font-bold border inline-flex items-center gap-1',
                          badge.cls
                        )}
                      >
                        {sub.urgency === 'urgent' && <AlertTriangle className="w-3 h-3" />}
                        {badge.label}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[var(--color-white)] border border-[var(--color-border-grid)] text-[11px] text-[var(--color-ink-secondary)] leading-relaxed flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--color-primary-ink)] shrink-0 mt-0.5" />
                      <span>{locale === 'ar' ? sub.aiSummaryAr : sub.aiSummaryEn}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onBookInSchedule(sub)}
                        className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:opacity-90"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>{p.intakeBookSlot}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenPatientFolders(sub)}
                        className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-[11px] font-bold text-[var(--color-ink)] inline-flex items-center gap-1 cursor-pointer hover:bg-[var(--color-surface-raised)]"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-[var(--color-primary-ink)]" />
                        <span>{p.intakeOpenFolder}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </ModuleCard>
        </div>
      </div>
    </div>
  );
}
