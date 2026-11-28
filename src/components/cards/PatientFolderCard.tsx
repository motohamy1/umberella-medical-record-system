'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import {
  ArrowUpRight,
  Calendar,
  Check,
  MoreVertical,
  Send,
  Trash2,
  User,
} from 'lucide-react';
import Folder from '@/components/ui/Folder';
import type { Patient, PatientStatus } from '@/data/types';
import { deletePatientAction, sendPatientInviteAction } from '@/data/actions';
import { getDictionary, type Locale } from '@/i18n';

export interface PatientFolderCardProps {
  patient: Patient;
  className?: string;
  locale?: Locale;
  colorIndex?: number;
  onOpenWorkspace?: (patientId: string) => void;
  onDeletePatient?: (patientId: string) => void | Promise<void>;
}

const FOLDER_PALETTE = [
  '#0F6B6E', // Clinical Spruce
  '#2B6CB0', // Slate Blue
  '#2E7D67', // Deep Sage
  '#6B4E9B', // Muted Plum
  '#C4511F', // Warm Terracotta
  '#3E5052', // Mineral Slate
  '#1C649C', // Medical Cerulean
  '#9F5808', // Clinical Amber
];

function resolveFolderColor(patient: Patient, colorIndex?: number): string {
  if (patient.status === 'Critical') return '#C43838';
  if (typeof colorIndex === 'number') {
    return FOLDER_PALETTE[colorIndex % FOLDER_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < patient.id.length; i += 1) {
    hash = (hash * 31 + patient.id.charCodeAt(i)) >>> 0;
  }
  return FOLDER_PALETTE[hash % FOLDER_PALETTE.length];
}

export function PatientFolderCard({
  patient,
  className,
  locale = 'ar',
  colorIndex,
  onOpenWorkspace,
  onDeletePatient,
}: PatientFolderCardProps) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    }
    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isMenuOpen]);

  const openEhr = () => {
    if (onOpenWorkspace) {
      onOpenWorkspace(patient.id);
    } else {
      router.push(`/clinic/patients/${patient.id}`);
    }
  };

  const handleSendInvite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await sendPatientInviteAction(patient.id);
      if (res.success) {
        setInviteSent(true);
        setTimeout(() => setIsMenuOpen(false), 800);
      }
    } catch (err) {
      console.error('Failed to send invite:', err);
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMenuOpen(false);
    const isGuide = patient.id === 'p-guide-001';
    const confirmed = window.confirm(
      isGuide
        ? locale === 'ar'
          ? 'هل أنت متأكد من حذف الملف التجريبي؟'
          : 'Are you sure you want to remove this sample guide folder?'
        : locale === 'ar'
          ? `هل أنت متأكد من حذف ملف المريض ${patient.name}؟`
          : `Are you sure you want to delete patient record for ${patient.name}?`
    );
    if (!confirmed) return;

    try {
      setIsDeleting(true);
      if (onDeletePatient) {
        await onDeletePatient(patient.id);
      } else {
        await deletePatientAction(patient.id);
        router.refresh();
      }
    } catch (err) {
      console.error('Failed to delete patient:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const getStatusBadge = (status: PatientStatus) => {
    switch (status) {
      case 'Critical':
        return 'bg-[var(--color-status-critical)] text-[var(--color-on-primary)]';
      case 'Follow-up':
        return 'bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)]';
      case 'Stable':
        return 'bg-[var(--color-status-success-soft)] text-[var(--color-status-success-ink)]';
      case 'Needs review':
        return 'bg-[var(--color-status-info-soft)] text-[var(--color-status-info-ink)]';
      case 'New':
      default:
        return 'bg-[var(--color-white)]/90 text-[var(--color-ink)]';
    }
  };

  const getStatusLabel = (status: PatientStatus) => {
    switch (status) {
      case 'Critical':
        return dict.folder.statusCritical;
      case 'Needs review':
        return dict.folder.statusNeedsReview;
      case 'Follow-up':
        return dict.folder.statusFollowUp;
      case 'New':
        return dict.folder.statusNew;
      case 'Stable':
        return dict.folder.statusStable;
      default:
        return status;
    }
  };

  const folderColor = resolveFolderColor(patient, colorIndex);

  const paperItems = useMemo(
    () => [
      {
        content: (
          <div
            dir={locale === 'ar' ? 'rtl' : 'ltr'}
            className="w-full h-full p-2 flex flex-col justify-between text-[var(--color-ink)] bg-[var(--color-white)]"
          >
            <div className="space-y-1">
              <span className="font-mono text-[8px] font-bold text-[var(--color-ink-muted)] block truncate">
                {patient.mrn}
              </span>
              <p className="text-[9.5px] font-bold leading-snug text-[var(--color-ink)] line-clamp-2">
                {patient.primaryConcern || (locale === 'ar' ? 'ملف سريري نشط' : 'Active clinical record')}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[8px] text-[var(--color-ink-muted)] truncate">
              <Calendar className="w-2.5 h-2.5 shrink-0" />
              {patient.lastVisitDate || (locale === 'ar' ? 'اليوم' : 'Today')}
            </span>
          </div>
        ),
      },
      {
        content: (
          <div
            dir={locale === 'ar' ? 'rtl' : 'ltr'}
            className="w-full h-full p-2 flex flex-col justify-between text-[var(--color-ink)] bg-[var(--color-white)]"
          >
            <div className="space-y-1">
              <span className="text-[8px] font-bold text-[var(--color-primary)] block">
                {locale === 'ar' ? 'بيانات المريض' : 'Patient Info'}
              </span>
              <div className="flex items-center gap-1 text-[8.5px] font-semibold text-[var(--color-ink)]">
                <User className="w-2.5 h-2.5 shrink-0 text-[var(--color-ink-muted)]" />
                <span>
                  {patient.age} {locale === 'ar' ? 'سنة' : 'y'} · {patient.sex}
                </span>
              </div>
            </div>
            <div className="space-y-1">
              <div className="h-1 w-4/5 rounded-full bg-[var(--color-border-grid)]" />
              <div className="h-1 w-3/5 rounded-full bg-[var(--color-border-grid)]" />
            </div>
          </div>
        ),
      },
      {
        content: (
          <div
            dir={locale === 'ar' ? 'rtl' : 'ltr'}
            className="w-full h-full p-2 flex flex-col justify-between text-[var(--color-ink)] bg-[var(--color-white)]"
          >
            <p className="text-[9px] font-semibold text-[var(--color-ink)] leading-snug">
              {locale === 'ar' ? 'التايم لاين والتحاليل والأدوية' : 'Timeline, labs & meds'}
            </p>
            <span className="inline-flex items-center gap-0.5 text-[8.5px] font-bold text-[var(--color-primary)]">
              <span>{dict.folder.openWorkspace}</span>
              <ArrowUpRight className="w-2.5 h-2.5" />
            </span>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [patient, locale]
  );

  return (
    <div
      onClick={openEhr}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openEhr();
        }
      }}
      aria-label={`${patient.name} - ${patient.mrn}`}
      className={clsx(
        'group relative inline-flex items-center justify-center cursor-pointer select-none',
        isMenuOpen && 'z-30',
        isDeleting && 'opacity-50 pointer-events-none',
        className
      )}
    >
      {/* Compact React Bits 3D Folder */}
      <Folder
        label={patient.name}
        color={folderColor}
        paperColor="#FCFEFD"
        variant="solid"
        mode="flap"
        layout="spread"
        theme="light"
        tabPosition={locale === 'ar' ? 'right' : 'left'}
        size={0.82}
        open={false}
        openOn="click"
        draggable={false}
        zoomOnClick={false}
        peek
        intro={false}
        items={paperItems}
        onItemClick={openEhr}
      />

      {/* Overlay Controls Directly on the Front Corners of the Folder */}
      <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-50 flex items-end justify-between gap-1.5">
        {/* Bottom-Start: Status pill + MRN */}
        <div className="flex flex-col items-start gap-0.5 min-w-0">
          <span
            className={clsx(
              'px-2 py-0.5 rounded-full text-[9.5px] font-bold shadow-2xs truncate max-w-[115px]',
              getStatusBadge(patient.status)
            )}
          >
            {getStatusLabel(patient.status)}
          </span>
          <span className="font-mono text-[9px] font-semibold text-white/85 drop-shadow-xs px-1 truncate">
            {patient.mrn}
          </span>
        </div>

        {/* Bottom-End: Kebab Menu + Corner Open Arrow inside the Folder */}
        <div
          className="pointer-events-auto flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen((prev) => !prev);
              }}
              className="w-6 h-6 rounded-full bg-black/20 hover:bg-black/35 text-white flex items-center justify-center transition-colors cursor-pointer backdrop-blur-xs"
              aria-label="Patient options"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>

            {isMenuOpen && (
              <div
                className="absolute end-0 bottom-8 w-44 rounded-xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] py-1.5 z-50 text-xs"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    openEhr();
                  }}
                  className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
                  <span>{dict.folder.openWorkspace}</span>
                </button>

                {!patient.userId && (
                  <button
                    type="button"
                    onClick={handleSendInvite}
                    className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                  >
                    {inviteSent ? (
                      <Check className="w-3.5 h-3.5 text-[var(--color-status-success)]" />
                    ) : (
                      <Send className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
                    )}
                    <span>
                      {inviteSent
                        ? locale === 'ar'
                          ? 'تم إرسال الدعوة'
                          : 'Invite sent'
                        : dict.folder.sendInvite}
                    </span>
                  </button>
                )}

                <div className="my-1 border-t border-[var(--color-border-grid)]" />

                <button
                  type="button"
                  onClick={handleDelete}
                  className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical-soft)] flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{locale === 'ar' ? 'حذف الملف' : 'Delete Record'}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openEhr();
            }}
            aria-label={dict.folder.openWorkspace}
            title={dict.folder.openWorkspace}
            className="w-7 h-7 rounded-full bg-[var(--color-white)]/95 text-[var(--color-ink)] hover:bg-[var(--color-white)] flex items-center justify-center shadow-sm transition-transform group-hover:scale-105 cursor-pointer"
          >
            <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.25]" />
          </button>
        </div>
      </div>
    </div>
  );
}
