'use client';

import React, { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export function FieldGroup({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-[var(--color-ink-secondary)]">
          {label}
          {required && <span className="text-[var(--color-status-critical-ink)] ms-0.5">*</span>}
        </label>
        {hint && <span className="text-[11px] text-[var(--color-ink-soft)]">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-[11px] font-medium text-[var(--color-status-critical-ink)]">{error}</p>}
    </div>
  );
}

export const TextInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(function TextInput({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      {...props}
      className={clsx(
        'w-full h-10 px-3.5 rounded-[12px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs sm:text-[13px] font-medium text-[var(--color-ink)] placeholder:text-[var(--color-ink-soft)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--color-primary-ink)] focus:ring-2 focus:ring-[var(--color-primary)]/25 disabled:opacity-50 disabled:bg-[var(--color-surface)]',
        className
      )}
    />
  );
});

export const TextArea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function TextArea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      {...props}
      className={clsx(
        'w-full px-3.5 py-2.5 rounded-[12px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs sm:text-[13px] font-medium text-[var(--color-ink)] placeholder:text-[var(--color-ink-soft)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--color-primary-ink)] focus:ring-2 focus:ring-[var(--color-primary)]/25 disabled:opacity-50',
        className
      )}
    />
  );
});

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  searchable = false,
  disabled = false,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value);
  const filtered = query.trim()
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(query.toLowerCase()) ||
          (o.sublabel && o.sublabel.toLowerCase().includes(query.toLowerCase()))
      )
    : options;

  return (
    <div ref={rootRef} className={clsx('relative', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
          setQuery('');
        }}
        className="w-full h-10 px-3.5 rounded-[12px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs sm:text-[13px] font-medium text-[var(--color-ink)] flex items-center justify-between gap-2 outline-none transition-[border-color,box-shadow] duration-150 hover:border-[var(--color-ink-soft)] focus:border-[var(--color-primary-ink)] focus:ring-2 focus:ring-[var(--color-primary)]/25 disabled:opacity-50 cursor-pointer text-start"
      >
        <span className={clsx('truncate', !selected && 'text-[var(--color-ink-soft)]')}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={clsx(
            'w-4 h-4 text-[var(--color-ink-muted)] shrink-0 transition-transform duration-150',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute z-50 mt-1.5 w-full min-w-[200px] rounded-[14px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] py-1.5 max-h-64 overflow-y-auto"
        >
          {searchable && options.length > 5 && (
            <div className="px-2 pb-1.5 mb-1 border-b border-[var(--color-border-grid)]">
              <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-[10px] bg-[var(--color-surface)]">
                <Search className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter…"
                  className="w-full bg-transparent text-xs outline-none text-[var(--color-ink)]"
                />
              </div>
            </div>
          )}
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-xs text-[var(--color-ink-muted)]">No matches</div>
          ) : (
            filtered.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={clsx(
                    'w-full px-3 py-2 text-start text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer',
                    active
                      ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] font-bold'
                      : 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate">{opt.label}</div>
                    {opt.sublabel && (
                      <div className="text-[10px] text-[var(--color-ink-muted)] truncate">{opt.sublabel}</div>
                    )}
                  </div>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ id: T; label: string; icon?: React.ReactNode; badge?: string | number }>;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'inline-flex flex-wrap items-center gap-1 p-1 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]',
        className
      )}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={clsx(
              'px-3.5 py-1.5 rounded-[10px] text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer select-none',
              active
                ? 'bg-[var(--color-white)] text-[var(--color-ink)] shadow-[var(--shadow-control)]'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            )}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge !== undefined && Number(opt.badge) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)] text-[10px] font-mono font-bold">
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ChipToggle({
  selected,
  onClick,
  children,
  className,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={clsx(
        'px-3 py-1.5 rounded-[10px] text-xs font-semibold border transition-all cursor-pointer select-none',
        selected
          ? 'bg-[var(--color-primary-soft)] border-[var(--color-primary-border)] text-[var(--color-primary-ink)] font-bold'
          : 'bg-[var(--color-white)] border-[var(--color-border-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
        className
      )}
    >
      {children}
    </button>
  );
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-xs font-bold text-[var(--color-ink)]">{label}</div>
        {description && (
          <p className="text-[11px] text-[var(--color-ink-muted)] leading-relaxed mt-0.5">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx(
          'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 cursor-pointer disabled:opacity-50',
          checked ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border-hairline)]'
        )}
      >
        <span
          className={clsx(
            'pointer-events-none inline-block h-5 w-5 rounded-full bg-[var(--color-white)] shadow-sm transition-transform duration-200',
            checked ? 'ltr:translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
          )}
        />
      </button>
    </div>
  );
}

export function SlideOverDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/25 backdrop-blur-[1px]"
          />
          <motion.aside
            initial={{ x: 24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="relative z-10 w-full max-w-md h-full bg-[var(--color-white)] border-s border-[var(--color-border-hairline)] shadow-2xl flex flex-col"
          >
            <div className="px-5 py-4 border-b border-[var(--color-border-grid)] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[var(--color-ink)] truncate">{title}</h2>
                {subtitle && (
                  <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5 truncate">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-[var(--color-surface)] hover:bg-[var(--color-border-grid)] flex items-center justify-center text-[var(--color-ink-muted)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
            {footer && (
              <div className="px-5 py-3.5 border-t border-[var(--color-border-grid)] bg-[var(--color-surface)]/60">
                {footer}
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
