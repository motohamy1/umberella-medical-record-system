'use client';

/**
 * ServiceTabs — Hero switch between the app's two major services.
 * Connected card in the Spotify style: header band (brand + time badge)
 * flowing into the tab strip; tabs switch the content panel below in-page.
 * Each panel surfaces the service's entry point with an "Open service" button.
 * Responsive width: full on mobile, max-w-5xl on desktop, centered.
 *
 * - Patients (EHR) → content panel + Open service to /clinic
 * - Clinic Schedule & Reg → content panel + Open service to /clinic/schedule
 */
import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Users, Calendar, ArrowUpRight, Clock } from 'lucide-react';
import { getDictionary, type Locale } from '@/i18n';

type ServiceId = 'patients' | 'schedule';

interface ServiceDef {
  id: ServiceId;
  labelKey: 'serviceEhrLabel' | 'serviceOpsLabel';
  icon: React.ReactNode;
  href: string;
  subtitleKey: 'scheduleTitle' | 'serviceEhrLabel';
}

const SERVICES: ServiceDef[] = [
  {
    id: 'patients',
    labelKey: 'serviceEhrLabel',
    icon: <Users className="w-4 h-4" />,
    href: '/clinic',
    subtitleKey: 'serviceEhrLabel',
  },
  {
    id: 'schedule',
    labelKey: 'serviceOpsLabel',
    icon: <Calendar className="w-4 h-4" />,
    href: '/clinic/schedule',
    subtitleKey: 'scheduleTitle',
  },
];

export function ServiceTabs({ className }: { className?: string }) {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>('en');
  const [now, setNow] = useState<string>('');
  const [active, setActive] = useState<ServiceId>('patients');
  const dict = getDictionary(locale);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), 1000);
    setNow(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    return () => clearInterval(t);
  }, []);

  const toggleLocale = () => setLocale((prev) => (prev === 'en' ? 'ar' : 'en'));
  const openService = () => router.push(SERVICES.find((s) => s.id === active)!.href);

  const svc = SERVICES.find((s) => s.id === active)!;
  const inactive = SERVICES.find((s) => s.id !== active)!;

  return (
    <section className={clsx('w-full max-w-5xl mx-auto', className)}>
      <div
        className={clsx(
          'relative flex flex-col rounded-[var(--radius-frame)] border border-[var(--color-border-hairline)] bg-[var(--color-surface-raised)] shadow-[var(--shadow-raised)] overflow-hidden',
        )}
      >
        {/* Header band — brand on start, time badge on end (Spotify style) */}
        <header className="px-6 sm:px-8 py-5 sm:py-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--color-primary)] flex items-center justify-center shadow-[var(--shadow-control)]">
              <Users className="w-5 h-5 text-[var(--color-on-primary)]" />
            </div>
            <div>
              <h2 className="font-semibold text-sm sm:text-base tracking-tight text-[var(--color-ink)] leading-none">
                Umbrella
              </h2>
              <p className="text-[10px] text-[var(--color-ink-muted)] leading-none">
                {dict.registration[svc.labelKey]}
              </p>
            </div>
          </div>
          <div className="ml-4 flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-2.5 py-1 text-[var(--color-on-primary)] text-xs shadow-[var(--shadow-control)]">
            <Clock className="w-3 h-3" />
            <span>{now}</span>
            <button
              type="button"
              onClick={toggleLocale}
              aria-label="Toggle language"
              className="ml-1 w-4 h-4 rounded-full bg-[var(--color-on-primary)]/10 flex items-center justify-center hover:bg-[var(--color-on-primary)]/20 transition-colors"
            >
              <span className="text-[10px]">{locale === 'en' ? 'AR' : 'EN'}</span>
            </button>
          </div>
        </header>

        {/* Tab strip — connected directly below the header band */}
        <div className="bg-[var(--color-white)]/50 px-6 sm:px-8 py-1 border-b border-[var(--color-border-hairline)]/40 flex items-center justify-center gap-2 overflow-x-auto scrollbar-none">
          {SERVICES.map((s) => {
            const isActive = s.id === active;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActive(s.id)}
                role="tab"
                aria-selected={isActive}
                className={clsx(
                  'inline-flex items-center gap-2 px-5 py-2.5 rounded-[var(--radius-pill)] text-xs sm:text-sm font-medium transition-all duration-200 whitespace-nowrap',
                  isActive
                    ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-[var(--shadow-control)]'
                    : 'bg-transparent text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]'
                )}
              >
                {s.icon}
                <span>{dict.registration[s.labelKey]}</span>
                {isActive && <ArrowUpRight className="w-3 h-3 ml-2" />}
              </button>
            );
          })}
        </div>

        {/* Active service content panel — what the tabs switch */}
        <div className="p-8 sm:p-10 text-center">
          <p className="text-[var(--color-ink-muted)] text-sm sm:text-base mb-6">
            {dict.registration[svc.subtitleKey]}
          </p>
          <button
            type="button"
            onClick={openService}
            className={clsx(
              'inline-flex items-center gap-2 px-6 py-3 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-medium shadow-[var(--shadow-control)] hover:bg-[var(--color-primary-hover)] hover:shadow-[var(--shadow-lift)] transition-all duration-150',
            )}
          >
            Open service <ArrowUpRight className="w-4 h-4" />
          </button>
          <p className="mt-4 text-[11px] text-[var(--color-ink-soft)]">
            Switch to {dict.registration[inactive.labelKey]} using the tabs above.
          </p>
        </div>
      </div>
    </section>
  );
}
