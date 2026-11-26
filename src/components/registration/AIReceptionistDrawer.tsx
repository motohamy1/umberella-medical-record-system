'use client';

import React, { useRef, useState } from 'react';
import { OverlaySheet } from '@/components/overlays/OverlaySheet';
import { sendReceptionistBotTurnAction } from '@/data/actions';
import type {
  BotChatTurn,
  ClinicConfig,
  RegistrationHubSnapshot,
} from '@/modules/registration/types';
import { getDictionary, type Locale } from '@/i18n';
import { Bot, Send, PhoneCall, Sparkles } from 'lucide-react';

export interface AIReceptionistDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  clinic: ClinicConfig;
  locale: Locale;
  onScheduleUpdated: (snapshot: RegistrationHubSnapshot) => void;
}

export function AIReceptionistDrawer({
  isOpen,
  onClose,
  clinic,
  locale,
  onScheduleUpdated,
}: AIReceptionistDrawerProps) {
  const dict = getDictionary(locale);
  const reg = dict.registration;
  const turnSeqRef = useRef(0);

  const [turns, setTurns] = useState<BotChatTurn[]>([
    {
      id: 'welcome',
      role: 'bot',
      timestamp: 'Live',
      text:
        locale === 'ar'
          ? `أهلاً بك في ${clinic.nameAr}. أنا مساعد الحجز الذكي، شايف جدول ${clinic.doctorNameAr} لحظة بلحظة. قولي اسم المريضة والوقت المناسب وهحسبلك الدورة تلقائياً!`
          : `Hello! I'm the smart receptionist for ${clinic.nameEn}. Tell me who you'd like to book (e.g. "Book Fatma Hassan at 7 PM") and I'll auto-resolve their visit cycle & book live.`,
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);

  const sendMessage = async (msg: string) => {
    const clean = msg.trim();
    if (!clean || isSending) return;

    turnSeqRef.current += 1;
    const userId = `u-${turnSeqRef.current}`;
    const userTurn: BotChatTurn = {
      id: userId,
      role: 'user',
      text: clean,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setTurns((prev) => [...prev, userTurn]);
    setInputText('');
    setIsSending(true);

    const res = await sendReceptionistBotTurnAction({
      message: clean,
      clinicId: clinic.id,
      locale,
    });
    setIsSending(false);

    if (res.success && res.data) {
      turnSeqRef.current += 1;
      const botTurn: BotChatTurn = {
        id: `b-${turnSeqRef.current}`,
        role: 'bot',
        text: res.data.replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        bookedBlockId: res.data.bookedBlock?.id,
      };
      setTurns((prev) => [...prev, botTurn]);
      onScheduleUpdated(res.data.snapshot);
    }
  };

  const quickPrompts =
    locale === 'ar'
      ? [
          'احجز متابعة حمل لفاطمة حسن الساعة 7',
          'إيه المواعيد الفاضية النهاردة؟',
          'حجز كشف مستعجل لعمر هاني',
        ]
      : [
          'Book Fatma Hassan at 7 PM',
          'What waves are open today?',
          'Urgent appointment for Omar Hany',
        ];

  return (
    <OverlaySheet isOpen={isOpen} onClose={onClose} title={reg.aiBotBtn}>
      <div className="flex flex-col h-[70vh] max-h-[560px] gap-3">
        {/* Live Channel Indicator */}
        <div className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-lg)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/25 text-xs">
          <span className="inline-flex items-center gap-2 font-bold text-[var(--color-ink)]">
            <Bot className="w-4 h-4" />
            <span>{locale === 'ar' ? 'متصل مباشرة بجدول العيادة الحي' : 'Connected Live to Clinic 2D Timeline'}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--color-accent)] text-[var(--color-ink)]">
            <PhoneCall className="w-3 h-3" />
            <span>Voice / WhatsApp</span>
          </span>
        </div>

        {/* Transcript */}
        <div className="flex-1 overflow-y-auto space-y-2.5 p-2 rounded-[var(--radius-lg)] bg-[var(--color-surface)]/50 border border-[var(--color-border-hairline)]">
          {turns.map((t) => (
            <div
              key={t.id}
              className={`flex flex-col max-w-[88%] ${
                t.role === 'user' ? 'ms-auto items-end' : 'me-auto items-start'
              }`}
            >
              <div
                className={`px-3.5 py-2.5 rounded-[var(--radius-lg)] text-xs whitespace-pre-line leading-relaxed ${
                  t.role === 'user'
                    ? 'bg-[var(--color-ink)] text-[var(--color-white)]'
                    : 'bg-[var(--color-white)] text-[var(--color-ink)] border border-[var(--color-ink-soft)]/30 shadow-2xs'
                }`}
              >
                {t.text}
              </div>
              <span className="text-[10px] text-[var(--color-ink-muted)] mt-0.5 px-1">
                {t.timestamp}
                {t.bookedBlockId ? ' · ✓ Synced to Timeline' : ''}
              </span>
            </div>
          ))}
          {isSending && (
            <div className="text-xs text-[var(--color-ink-muted)] px-2 italic">
              {dict.common.loading}
            </div>
          )}
        </div>

        {/* Quick Chips */}
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => sendMessage(q)}
              className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] hover:bg-[var(--color-accent)]/40 border border-[var(--color-ink-soft)]/30 text-[11px] font-medium text-[var(--color-ink)] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3 h-3" />
              <span>{q}</span>
            </button>
          ))}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(inputText);
          }}
          className="flex items-center gap-2 pt-1"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              locale === 'ar'
                ? 'كلم البوت كأنه موظف استقبال...'
                : 'Talk to the AI receptionist...'
            }
            className="flex-1 px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/30 text-xs text-[var(--color-ink)] focus:outline-none focus:ring-1 focus:ring-[var(--color-ink)]"
          />
          <button
            type="submit"
            disabled={isSending || !inputText.trim()}
            className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{locale === 'ar' ? 'إرسال' : 'Send'}</span>
          </button>
        </form>
      </div>
    </OverlaySheet>
  );
}
