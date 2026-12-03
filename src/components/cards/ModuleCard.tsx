'use client';

/**
 * ModuleCard — Container card in surfaceRaised with shallow shadow.
 * Carries top title, optional up-right arrow CircleButton, and optional center handle hump (ref-2).
 */

import React from 'react';
import { clsx } from 'clsx';
import { ArrowUpRight } from 'lucide-react';
import { CircleButton } from '../primitives/CircleButton';

export type ModuleCardTone = 'default' | 'teal' | 'yellow' | 'coral' | 'lilac' | 'sage';

const TONE_ACCENT_BAR: Record<Exclude<ModuleCardTone, 'default'>, string> = {
  teal: 'bg-[var(--color-brand-teal)]',
  yellow: 'bg-[var(--color-brand-yellow)]',
  coral: 'bg-[var(--color-brand-coral)]',
  lilac: 'bg-[var(--color-brand-lilac)]',
  sage: 'bg-[var(--color-brand-sage)]',
};

const TONE_ICON_BADGE: Record<Exclude<ModuleCardTone, 'default'>, string> = {
  teal: 'bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)]',
  yellow: 'bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)]',
  coral: 'bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)]',
  lilac: 'bg-[var(--color-brand-lilac)] text-[var(--color-ink)]',
  sage: 'bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)]',
};

export interface ModuleCardProps {
  title?: string;
  badge?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: ModuleCardTone;
  onExpand?: () => void;
  expandLabel?: string;
  hasHandleHump?: boolean;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  'data-testid'?: string;
}

export function ModuleCard({
  title,
  badge,
  icon,
  tone = 'default',
  onExpand,
  expandLabel = 'Expand details',
  hasHandleHump = false,
  children,
  className,
  contentClassName,
  'data-testid': dataTestId,
}: ModuleCardProps) {
  return (
    <section
      data-testid={dataTestId}
      className={clsx(
        'relative overflow-hidden glass-card rounded-[var(--radius-card)]',
        'p-4 sm:p-5 flex flex-col',
        'transition-[box-shadow,transform] duration-150 ease-out',
        className
      )}
    >
      {tone !== 'default' && (
        <span
          aria-hidden="true"
          className={clsx('absolute top-0 inset-x-0 h-[3px]', TONE_ACCENT_BAR[tone])}
        />
      )}

      {/* Subtle architectural corner registration ticks */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 start-2.5 w-2 h-2 border-t border-s border-[var(--color-ink-soft)]/30 rounded-tl-[2px]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2.5 end-2.5 w-2 h-2 border-b border-e border-[var(--color-ink-soft)]/30 rounded-br-[2px]"
      />

      {/* Top center gentle handle hump from ref-2 */}
      {hasHandleHump && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 w-8 h-1 bg-[var(--color-ink-soft)]/50 rounded-full" />
      )}

      {(title || onExpand || badge || icon) && (
        <header className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <span
                className={clsx(
                  'w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center shrink-0',
                  tone !== 'default'
                    ? TONE_ICON_BADGE[tone]
                    : 'bg-[var(--color-surface)] text-[var(--color-ink)]'
                )}
              >
                {icon}
              </span>
            )}
            {title && (
              <h2 className="text-base sm:text-lg font-semibold text-[var(--color-ink)] tracking-tight truncate">
                {title}
              </h2>
            )}
            {badge}
          </div>

          {onExpand && (
            <CircleButton
              size="sm"
              icon={<ArrowUpRight className="w-3.5 h-3.5" />}
              label={expandLabel}
              onClick={onExpand}
            />
          )}
        </header>
      )}

      <div className={clsx('flex-1', contentClassName)}>{children}</div>
    </section>
  );
}
