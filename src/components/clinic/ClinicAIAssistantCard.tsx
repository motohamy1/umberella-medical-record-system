'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Bot, Send, Sparkles } from 'lucide-react';
import { simulateBotTurnAction } from '@/modules/bot/actions';
import type { QuickReplyButton } from '@/modules/channels/types';
import type { Locale } from '@/i18n';

interface QuickTurn {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  buttons?: QuickReplyButton[];
  statusUrl?: string | null;
}

export function ClinicAIAssistantCard({
  orgId,
  locale,
  autonomyLevel = 2,
  onBoardMutated,
}: {
  orgId: string;
  locale: Locale;
  autonomyLevel?: number;
  onBoardMutated?: () => void;
}) {
  const isAr = locale === 'ar';
  const [chatId] = useState(() => `board-ai-${Date.now()}`);
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<QuickTurn[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendPrompt = async (text: string, callbackData?: string | null) => {
    const trimmed = text.trim();
    if (!orgId || !trimmed || isSending) return;
    setIsSending(true);
    setError(null);
    setInput('');
    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, sender: 'user', text: trimmed }]);

    const res = await simulateBotTurnAction({
      orgId,
      chatId,
      senderName: isAr ? 'تجربة العيادة' : 'Clinic Preview',
      senderPhone: '01012345678',
      text: trimmed,
      callbackData: callbackData ?? null,
    });

    setIsSending(false);
    if (res.success && res.data) {
      if (res.data.reply) {
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            sender: 'ai',
            text: res.data!.reply!.text,
            buttons: res.data!.reply!.buttons,
            statusUrl: res.data!.statusUrl,
          },
        ]);
      }
      onBoardMutated?.();
    } else {
      setError(res.error || (isAr ? 'تعذر تشغيل المساعد الذكي' : 'AI assistant failed to respond'));
    }
  };

  const quickPrompts = isAr
    ? ['عايز أحجز كشف النهارده', 'المواعيد المتاحة إيه؟', 'هتأخر 30 دقيقة']
    : ['Book an appointment today', 'What slots are open?', 'Running 30 min late'];

  const autonomyLabel =
    autonomyLevel === 1
      ? isAr
        ? 'بموافقة الطبيب'
        : 'Approval mode'
      : autonomyLevel === 3
        ? isAr
          ? 'تشغيل تلقائي كامل'
          : 'Full auto'
        : isAr
          ? 'حجز تلقائي ذكي'
          : 'Smart auto-book';

  return (
    <section className="relative rounded-[var(--radius-card)] bg-[var(--color-surface-raised)] shadow-[var(--shadow-raised)] overflow-hidden">
      <div className="px-4 py-3 bg-[var(--color-brand-lilac)] border-b border-[var(--color-border-hairline)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-brand-yellow)] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 stroke-[2]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--color-ink)] truncate">
              {isAr ? 'المساعد الذكي للعيادة' : 'Clinic AI Assistant'}
            </h2>
            <p className="text-[11px] font-semibold text-[var(--color-brand-lilac-deep)] truncate">
              {autonomyLabel}
            </p>
          </div>
        </div>
        <Link
          href="/clinic?tab=inbox"
          className="inline-flex items-center gap-1 ps-2.5 pe-2 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)] shadow-[var(--shadow-control)] text-[11px] font-bold text-[var(--color-ink)] hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,box-shadow] duration-150 ease-out shrink-0"
        >
          <span>{isAr ? 'مساحة الذكاء' : 'Full View'}</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-[var(--color-brand-lilac-deep)] stroke-[2]" />
        </Link>
      </div>

      <div className="p-4 space-y-3">
        <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">
          {isAr
            ? 'جرّب المساعد الذكي مباشرة لحجز المواعيد، الرد على استفسارات المرضى، أو إبلاغهم بالتأخير.'
            : 'Test your clinic AI directly to book visits, answer patient questions, or announce delays.'}
        </p>

        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={!orgId || isSending}
              onClick={() => sendPrompt(prompt)}
              className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-brand-lilac)] shadow-[var(--shadow-control)] text-[11px] font-semibold text-[var(--color-ink)] active:scale-[0.96] transition-[transform,background-color] duration-150 ease-out cursor-pointer disabled:opacity-40"
            >
              {prompt}
            </button>
          ))}
        </div>

        {turns.length > 0 && (
          <div className="max-h-56 overflow-y-auto space-y-2 p-2.5 rounded-[14px] bg-[var(--color-surface)] shadow-[var(--shadow-border)]">
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex ${turn.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3 py-2 text-xs space-y-1.5 ${
                    turn.sender === 'user'
                      ? 'bg-[var(--color-ink)] text-[var(--color-white)]'
                      : 'bg-[var(--color-white)] text-[var(--color-ink)] border border-[var(--color-border-hairline)]'
                  }`}
                >
                  {turn.sender === 'ai' && (
                    <div className="flex items-center gap-1 text-[10px] font-bold text-[var(--color-primary-ink)]">
                      <Bot className="w-3 h-3" />
                      <span>{isAr ? 'المساعد الذكي' : 'AI Assistant'}</span>
                    </div>
                  )}
                  <div className="whitespace-pre-wrap leading-relaxed">{turn.text}</div>
                  {turn.buttons && turn.buttons.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {turn.buttons.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          disabled={isSending}
                          onClick={() => sendPrompt(b.label, b.id)}
                          className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] text-[11px] font-bold cursor-pointer hover:bg-[var(--color-accent)]"
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {turn.statusUrl && (
                    <Link
                      href={turn.statusUrl}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--color-primary-ink)] underline"
                    >
                      {isAr ? 'رابط متابعة المريض' : 'Patient Status Link'}
                      <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={isAr ? 'اكتب رسالة لتجربة المساعد الذكي...' : 'Message your AI assistant...'}
            disabled={!orgId || isSending}
            className="flex-1 min-w-0 px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs text-[var(--color-ink)]"
          />
          <button
            type="submit"
            disabled={!orgId || !input.trim() || isSending}
            aria-label={isAr ? 'إرسال' : 'Send'}
            className="w-8 h-8 rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </section>
  );
}
