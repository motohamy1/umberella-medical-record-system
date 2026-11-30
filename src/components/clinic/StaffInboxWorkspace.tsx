'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { PillTabs } from '@/components/primitives/PillTabs';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { getDictionary, type Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import { fetchClinicConfigAction } from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  fetchInboxConversationsAction,
  saveTelegramChannelAction,
  sendStaffInboxReplyAction,
  simulateBotTurnAction,
  toggleConversationStateAction,
  type InboxConversation,
} from '@/modules/bot/actions';
import type { QuickReplyButton } from '@/modules/channels/types';
import { TrialBanner } from './TrialBanner';
import { computeTrialStatus } from '@/modules/onboarding/schemas';
import { Bot, MessageSquare, Send, ShieldAlert, UserCheck, Wrench } from 'lucide-react';

type InboxTab = 'inbox' | 'simulator' | 'telegram';

interface SimTurn {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  buttons?: QuickReplyButton[];
  statusUrl?: string | null;
}

export function StaffInboxWorkspace() {
  const [locale, setLocale] = useState<Locale>('ar');
  const [activeTab, setActiveTab] = useState<InboxTab>('inbox');
  const [config, setConfig] = useState<ClinicConfigurationSnapshot | null>(null);
  const [orgId, setOrgId] = useState<string | undefined>(undefined);
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Simulator state
  const [simChatId, setSimChatId] = useState('sim-session');
  const [simPhone, setSimPhone] = useState('01009998877');
  const [simInput, setSimInput] = useState('');
  const [simTurns, setSimTurns] = useState<SimTurn[]>([]);
  const [isSending, setIsSending] = useState(false);

  // Telegram setup state
  const [tgForm, setTgForm] = useState({ displayName: '', botUsername: '', botToken: '' });
  const [tgSaved, setTgSaved] = useState<{ accountId: string; webhookSecret: string } | null>(null);

  const dict = getDictionary(locale);
  const t = dict.inbox;
  const isAr = locale === 'ar';

  useEffect(() => {
    const saved = getClientLocale();
    setLocale(saved);
    applyDocumentLocale(saved);
    setSimChatId(`sim-${Date.now()}`);
  }, []);

  useEffect(() => {
    fetchClinicConfigAction(orgId).then((res) => {
      if (res.success && res.data) setConfig(res.data);
    });
  }, [orgId]);

  const activeOrgId = config?.organization.id || '';

  const refreshInbox = useCallback(async () => {
    if (!activeOrgId) return;
    const res = await fetchInboxConversationsAction(activeOrgId);
    if (res.success && res.data) {
      setConversations(res.data);
      setSelectedConvId((prev) => prev || res.data?.[0]?.id || null);
    }
  }, [activeOrgId]);

  useEffect(() => {
    refreshInbox();
  }, [refreshInbox]);

  const selectedConv = conversations.find((c) => c.id === selectedConvId) || null;

  const sendSim = async (text: string, callbackData?: string) => {
    if (!activeOrgId || !text.trim() || isSending) return;
    setIsSending(true);
    setError(null);
    setSimTurns((prev) => [...prev, { id: `u-${Date.now()}`, sender: 'user', text }]);
    setSimInput('');
    const res = await simulateBotTurnAction({
      orgId: activeOrgId,
      chatId: simChatId,
      senderName: isAr ? 'مريض تجريبي' : 'Demo Contact',
      senderPhone: simPhone,
      text,
      callbackData: callbackData ?? null,
    });
    setIsSending(false);
    if (res.success && res.data?.reply) {
      setSimTurns((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: res.data!.reply!.text,
          buttons: res.data!.reply!.buttons,
          statusUrl: res.data!.statusUrl,
        },
      ]);
      refreshInbox();
    } else if (res.error) {
      setError(res.error);
    }
  };

  const toggleLocale = () => {
    const next: Locale = isAr ? 'en' : 'ar';
    setLocale(next);
    setClientLocale(next);
  };

  const tabs = [
    { id: 'inbox', label: t.tabInbox, icon: <MessageSquare className="w-3.5 h-3.5" /> },
    { id: 'simulator', label: t.tabSimulator, icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'telegram', label: t.tabTelegram, icon: <Wrench className="w-3.5 h-3.5" /> },
  ];

  const input =
    'w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs text-[var(--color-ink)]';

  const trial = config ? computeTrialStatus(config.organization.trialEndsAt) : null;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={t.pageTitle}
          controls={
            <div className="flex flex-wrap items-center gap-2">
              {trial && !trial.isExpired && <TrialBanner trial={trial} locale={locale} />}
              {config && config.availableOrganizations.length > 1 && (
                <select
                  value={activeOrgId}
                  onChange={(e) => setOrgId(e.target.value)}
                  className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold border border-[var(--color-border-hairline)]"
                >
                  {config.availableOrganizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}
              <Link
                href="/clinic/board"
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)]"
              >
                {dict.board.pageTitle}
              </Link>
              <Link
                href="/clinic/settings"
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)]"
              >
                {dict.settings.pageTitle}
              </Link>
              <button
                type="button"
                onClick={toggleLocale}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold cursor-pointer"
              >
                {isAr ? 'EN' : 'عربي'}
              </button>
              <Link
                href="/clinic"
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
              >
                {t.backToClinic}
              </Link>
            </div>
          }
        />

        <main className="flex-1 p-4 sm:p-6 space-y-4 overflow-y-auto">
          {trial?.isExpired && <TrialBanner trial={trial} locale={locale} />}
          <PillTabs tabs={tabs} activeTab={activeTab} onChange={(id) => setActiveTab(id as InboxTab)} />

          {error && (
            <div className="p-3 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical)] text-xs font-semibold">
              {error}
            </div>
          )}

          {activeTab === 'inbox' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <ModuleCard title={t.tabInbox}>
                <div className="space-y-2 mt-3">
                  {conversations.length === 0 ? (
                    <p className="text-xs text-[var(--color-ink-muted)]">{t.emptyConversations}</p>
                  ) : (
                    conversations.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedConvId(c.id)}
                        className={`w-full p-3 rounded-xl border text-start cursor-pointer ${
                          selectedConvId === c.id
                            ? 'bg-[var(--color-accent)] border-[var(--color-primary)]'
                            : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[var(--color-ink)] truncate">
                            {c.contactName || c.externalChatId}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-[var(--radius-pill)] text-[10px] font-bold ${
                              c.state === 'handed_off'
                                ? 'bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning)]'
                                : 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                            }`}
                          >
                            {c.state === 'handed_off' ? t.handedOffBadge : t.botActiveBadge}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--color-ink-muted)] mt-0.5 truncate">
                          {c.channel} · {c.contactPhone || '—'}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </ModuleCard>

              <div className="lg:col-span-2">
                <ModuleCard title={selectedConv?.contactName || t.tabInbox}>
                  {selectedConv ? (
                    <div className="space-y-3 mt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--color-border-grid)]">
                        <span className="text-xs text-[var(--color-ink-muted)]">
                          {selectedConv.contactPhone || selectedConv.externalChatId}
                          {selectedConv.handoffReason ? ` · ${selectedConv.handoffReason}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await toggleConversationStateAction({
                              orgId: activeOrgId,
                              conversationId: selectedConv.id,
                              state: selectedConv.state === 'handed_off' ? 'bot' : 'handed_off',
                            });
                            refreshInbox();
                          }}
                          className="px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {selectedConv.state === 'handed_off' ? (
                            <>
                              <Bot className="w-3.5 h-3.5" /> {t.returnToBot}
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3.5 h-3.5" /> {t.takeOver}
                            </>
                          )}
                        </button>
                      </div>

                      <div className="space-y-2 max-h-80 overflow-y-auto">
                        {selectedConv.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`p-3 rounded-xl text-xs whitespace-pre-wrap ${
                              m.direction === 'inbound'
                                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] me-10'
                                : 'bg-[var(--color-primary-soft)] text-[var(--color-ink)] ms-10'
                            }`}
                          >
                            <div className="text-[10px] font-bold text-[var(--color-ink-muted)] mb-1">
                              {m.senderType}
                            </div>
                            {m.text}
                          </div>
                        ))}
                      </div>

                      <form
                        className="flex gap-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!replyText.trim()) return;
                          await sendStaffInboxReplyAction({
                            orgId: activeOrgId,
                            conversationId: selectedConv.id,
                            text: replyText,
                          });
                          setReplyText('');
                          refreshInbox();
                        }}
                      >
                        <input
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder={t.replyPlaceholder}
                          className={input}
                        />
                        <button
                          type="submit"
                          className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {t.sendReply}
                        </button>
                      </form>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--color-ink-muted)] mt-3">{t.emptyConversations}</p>
                  )}
                </ModuleCard>
              </div>
            </div>
          )}

          {activeTab === 'simulator' && (
            <ModuleCard title={t.tabSimulator}>
              <div className="space-y-3 mt-3 max-w-2xl">
                <input
                  dir="ltr"
                  value={simPhone}
                  onChange={(e) => setSimPhone(e.target.value)}
                  placeholder={t.simPhoneLabel}
                  className={input}
                />

                <div className="space-y-2 min-h-[180px] max-h-80 overflow-y-auto p-3 rounded-2xl bg-[var(--color-surface)]/50 border border-[var(--color-border-hairline)]">
                  {simTurns.map((turn) => (
                    <div key={turn.id} className="space-y-1.5">
                      <div
                        className={`p-3 rounded-xl text-xs whitespace-pre-wrap ${
                          turn.sender === 'user'
                            ? 'bg-[var(--color-ink)] text-[var(--color-white)] ms-10'
                            : 'bg-[var(--color-white)] text-[var(--color-ink)] me-10 border border-[var(--color-border-hairline)]'
                        }`}
                      >
                        {turn.text}
                        {turn.statusUrl && (
                          <div className="mt-2">
                            <Link
                              href={turn.statusUrl}
                              target="_blank"
                              className="text-[var(--color-primary)] font-bold underline"
                            >
                              {turn.statusUrl}
                            </Link>
                          </div>
                        )}
                      </div>
                      {turn.buttons && turn.buttons.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {turn.buttons.map((btn) => (
                            <button
                              key={btn.id}
                              type="button"
                              onClick={() => sendSim(btn.label, btn.id)}
                              className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold cursor-pointer"
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendSim(simInput);
                  }}
                >
                  <input
                    value={simInput}
                    onChange={(e) => setSimInput(e.target.value)}
                    placeholder={t.simPlaceholder}
                    className={input}
                  />
                  <button
                    type="submit"
                    disabled={isSending || !simInput.trim()}
                    className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {t.simSend}
                  </button>
                </form>
              </div>
            </ModuleCard>
          )}

          {activeTab === 'telegram' && (
            <ModuleCard title={t.tabTelegram}>
              <form
                className="space-y-3 mt-3 max-w-lg"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await saveTelegramChannelAction({
                    orgId: activeOrgId,
                    ...tgForm,
                  });
                  if (res.success && res.data) {
                    setTgSaved(res.data);
                    setError(null);
                  } else {
                    setError(res.error || 'Failed to save Telegram bot');
                  }
                }}
              >
                <input
                  required
                  placeholder={t.tgBotName}
                  value={tgForm.displayName}
                  onChange={(e) => setTgForm({ ...tgForm, displayName: e.target.value })}
                  className={input}
                />
                <input
                  required
                  placeholder={t.tgBotUsername}
                  value={tgForm.botUsername}
                  onChange={(e) => setTgForm({ ...tgForm, botUsername: e.target.value })}
                  className={input}
                />
                <input
                  required
                  type="password"
                  placeholder={t.tgBotToken}
                  value={tgForm.botToken}
                  onChange={(e) => setTgForm({ ...tgForm, botToken: e.target.value })}
                  className={input}
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                >
                  {t.tgConnectBtn}
                </button>

                {tgSaved && (
                  <div className="p-3 rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-ink)] text-xs space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-[var(--color-primary)]" />
                      {t.tgWebhookHint}
                    </div>
                    <code className="block font-mono break-all">
                      /api/webhooks/telegram/{tgSaved.accountId}
                    </code>
                    <div className="text-[11px] text-[var(--color-ink-muted)] font-mono break-all">
                      X-Telegram-Bot-Api-Secret-Token: {tgSaved.webhookSecret}
                    </div>
                  </div>
                )}
              </form>
            </ModuleCard>
          )}
        </main>
      </AppFrame>
    </div>
  );
}
