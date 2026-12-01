'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { AppFrame } from '@/components/primitives/AppFrame';
import { AddPatientSheet } from '@/components/forms/AddPatientSheet';
import {
  ClinicNotchNavbar,
  type ClinicTabId,
} from '@/components/clinic/ClinicNotchNavbar';
import { ScheduleWorkspace } from '@/components/clinic/ScheduleWorkspace';
import { PatientsWorkspace } from '@/components/clinic/PatientsWorkspace';
import { SmartIntakeWorkspace } from '@/components/clinic/SmartIntakeWorkspace';
import { LiveDayBoard } from '@/components/clinic/LiveDayBoard';
import { StaffInboxWorkspace } from '@/components/clinic/StaffInboxWorkspace';
import { ClinicSettingsWorkspace } from '@/components/clinic/ClinicSettingsWorkspace';
import { authClient } from '@/lib/auth/client';
import type { Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import {
  deletePatientAction,
  fetchClinicStatsAction,
  fetchPatientsAction,
} from '@/data/actions';
import type { ClinicStats, Patient } from '@/data/types';
import { TrialBanner } from '@/components/clinic/TrialBanner';
import { getCurrentOrgTrialAction } from '@/modules/onboarding/actions';
import type { TrialStatus } from '@/modules/onboarding/schemas';

const PAGE_SIZE = 9;

function parseTabParam(raw: string | null): ClinicTabId {
  if (
    raw === 'board' ||
    raw === 'inbox' ||
    raw === 'patients' ||
    raw === 'intake' ||
    raw === 'schedule' ||
    raw === 'settings'
  ) {
    return raw;
  }
  return 'board';
}

interface SessionUser {
  name?: string | null;
  email?: string | null;
  image?: string | null;
}

function UnifiedClinicShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [locale, setLocale] = useState<Locale>('ar');
  useEffect(() => {
    const saved = getClientLocale();
    setLocale(saved);
    applyDocumentLocale(saved);
  }, []);
  const activeTab = parseTabParam(searchParams.get('tab'));

  const handleTabChange = (tab: ClinicTabId) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.replace(`/clinic?${params.toString()}`, { scroll: false });
  };

  // Neon Auth Session
  const { data: session } = authClient.useSession();
  const [resolvedUser, setResolvedUser] = useState<SessionUser | null>(null);
  useEffect(() => {
    let cancelled = false;
    authClient
      .getSession()
      .then((res: { data?: { user?: SessionUser | null } | null }) => {
        if (!cancelled && res?.data?.user) setResolvedUser(res.data.user);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const sessionUser: SessionUser | null = (session?.user as SessionUser | undefined) || resolvedUser;
  const doctorDisplayName =
    sessionUser?.name || sessionUser?.email?.split('@')[0] || (locale === 'ar' ? 'د. الطبيب' : 'Clinician');

  // Shared Patient Folders & Clinic Stats state
  const [patients, setPatients] = useState<Patient[]>([]);
  const [stats, setStats] = useState<ClinicStats>({
    totalPatients: 0,
    completedToday: 0,
    waitTimes: '0 min',
    newAdmits: 0,
  });
  const [isLoadingPatients, setIsLoadingPatients] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [pageOffset, setPageOffset] = useState(0);
  const [activeFilter, setActiveFilter] = useState<'recent' | 'today' | 'needsAttention' | 'critical'>('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddPatientOpen, setIsAddPatientOpen] = useState(false);
  const [trial, setTrial] = useState<TrialStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCurrentOrgTrialAction()
      .then((res) => {
        if (!cancelled && res.success && res.data) {
          setTrial(res.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchPatientsAction(activeFilter, searchQuery, PAGE_SIZE + 1, 0),
      fetchClinicStatsAction(),
    ])
      .then(([pts, st]) => {
        if (cancelled) return;
        if (pts.length > PAGE_SIZE) {
          setHasMore(true);
          setPatients(pts.slice(0, PAGE_SIZE));
        } else {
          setHasMore(false);
          setPatients(pts);
        }
        setStats(st);
        setPageOffset(0);
      })
      .catch((err) => {
        console.error('Failed to load clinic data:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPatients(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFilter, searchQuery]);

  const handleLoadMore = async () => {
    setIsLoadingMore(true);
    const nextOffset = pageOffset + PAGE_SIZE;
    try {
      const nextBatch = await fetchPatientsAction(activeFilter, searchQuery, PAGE_SIZE + 1, nextOffset);
      if (nextBatch.length > PAGE_SIZE) {
        setHasMore(true);
        setPatients((prev) => [...prev, ...nextBatch.slice(0, PAGE_SIZE)]);
      } else {
        setHasMore(false);
        setPatients((prev) => [...prev, ...nextBatch]);
      }
      setPageOffset(nextOffset);
    } catch (err) {
      console.error('Failed to load more patients:', err);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handlePatientCreated = (newPatient: Patient) => {
    setPatients((prev) => [newPatient, ...prev]);
    setStats((prev) => ({
      ...prev,
      totalPatients: prev.totalPatients + 1,
    }));
  };

  const handleDeletePatient = async (patientId: string) => {
    try {
      const res = await deletePatientAction(patientId);
      if (res.success) {
        setPatients((prev) => prev.filter((p) => p.id !== patientId));
        setStats((prev) => ({
          ...prev,
          totalPatients: Math.max(0, prev.totalPatients - 1),
        }));
      }
    } catch (err) {
      console.error('Failed to delete patient:', err);
    }
  };

  const handleSignOut = async () => {
    await authClient.signOut();
    router.push('/login');
  };

  const attentionCount = patients.filter(
    (p) => p.status === 'Needs review' || p.status === 'Critical'
  ).length;

  return (
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full h-[100dvh] overflow-hidden flex flex-col">
      <AppFrame>
        {/* Top Navbar with Profile + Notification | Fluid Notch Tabs | Subscription + Switches */}
        <ClinicNotchNavbar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          locale={locale}
          onToggleLocale={() => {
            const next: Locale = locale === 'ar' ? 'en' : 'ar';
            setLocale(next);
            setClientLocale(next);
          }}
          doctorDisplayName={doctorDisplayName}
          doctorEmail={sessionUser?.email ?? undefined}
          doctorAvatarUrl={sessionUser?.image ?? undefined}
          onSignOut={handleSignOut}
          onAddPatient={() => setIsAddPatientOpen(true)}
          unreadCount={attentionCount}
          trial={trial}
        />

        {/* Connected Workspace Canvas — switches directly from the Navbar Notch Tabs */}
        <main className="flex-1 p-3.5 sm:p-5 overflow-y-auto bg-transparent">
          {trial?.isExpired && (
            <div className="mb-4">
              <TrialBanner trial={trial} locale={locale} />
            </div>
          )}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {activeTab === 'board' && <LiveDayBoard embedded externalLocale={locale} />}

              {activeTab === 'inbox' && <StaffInboxWorkspace embedded externalLocale={locale} />}

              {activeTab === 'schedule' && (
                <ScheduleWorkspace
                  locale={locale}
                  externalPatients={patients}
                  onOpenAddPatient={() => setIsAddPatientOpen(true)}
                />
              )}

              {activeTab === 'patients' && (
                <PatientsWorkspace
                  locale={locale}
                  patients={patients}
                  stats={stats}
                  isLoading={isLoadingPatients}
                  isLoadingMore={isLoadingMore}
                  hasMore={hasMore}
                  activeFilter={activeFilter}
                  onFilterChange={setActiveFilter}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  onLoadMore={handleLoadMore}
                  onOpenAddPatient={() => setIsAddPatientOpen(true)}
                  onDeletePatient={handleDeletePatient}
                />
              )}

              {activeTab === 'intake' && (
                <SmartIntakeWorkspace
                  locale={locale}
                  onBookInSchedule={() => handleTabChange('schedule')}
                  onOpenPatientFolders={(sub) => {
                    setSearchQuery(sub.patientName);
                    handleTabChange('patients');
                  }}
                />
              )}

              {activeTab === 'settings' && <ClinicSettingsWorkspace embedded externalLocale={locale} />}
            </motion.div>
          </AnimatePresence>
        </main>

        <AddPatientSheet
          isOpen={isAddPatientOpen}
          onClose={() => setIsAddPatientOpen(false)}
          onSuccess={handlePatientCreated}
        />
      </AppFrame>
    </div>
  );
}

export default function ClinicHomePage() {
  return (
    <Suspense fallback={null}>
      <UnifiedClinicShell />
    </Suspense>
  );
}
