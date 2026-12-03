'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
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
import { ReceptionWorkspace } from '@/components/clinic/ReceptionWorkspace';
import { AIAssistantWorkspace } from '@/components/clinic/AIAssistantWorkspace';
import { ClinicSettingsWorkspace } from '@/components/clinic/ClinicSettingsWorkspace';
import { TrialBanner } from '@/components/clinic/TrialBanner';
import { authClient } from '@/lib/auth/client';
import type { SerializableStaffContext } from '@/lib/auth/context';
import type { Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import {
  deletePatientAction,
  fetchClinicStatsAction,
  fetchPatientsAction,
} from '@/data/actions';
import type { ClinicStats, Patient } from '@/data/types';
import { getCurrentOrgTrialAction } from '@/modules/onboarding/actions';
import type { TrialStatus } from '@/modules/onboarding/schemas';
import { getCurrentStaffContextAction, switchActiveOrgAction } from '@/modules/team/actions';
import { clearAllOfflineClinicData } from '@/lib/resilience/offlineClinicStore';
import { fetchAutomationSnapshotAction } from '@/modules/automation/actions';
import { fetchInboxConversationsAction } from '@/modules/bot/actions';

const PAGE_SIZE = 9;

function parseTabParam(raw: string | null): ClinicTabId {
  if (raw === 'schedule' || raw === 'board') return 'schedule';
  if (raw === 'patients') return 'patients';
  if (raw === 'reception' || raw === 'inbox' || raw === 'intake') return 'reception';
  if (raw === 'ai') return 'ai';
  if (raw === 'settings') return 'settings';
  return 'schedule';
}

interface SessionUser {
  name?: string | null;
  email?: string | null;
  image?: string | null;
}

function UnifiedClinicShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [locale, setLocale] = useState<Locale>(() =>
    typeof window !== 'undefined' ? getClientLocale() : 'ar'
  );
  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const activeTab = parseTabParam(searchParams.get('tab'));

  const handleTabChange = (tab: ClinicTabId) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.replace(`/clinic?${params.toString()}`, { scroll: false });
  };

  const { data: session } = authClient.useSession();
  const [resolvedUser, setResolvedUser] = useState<SessionUser | null>(null);
  const [staffCtx, setStaffCtx] = useState<SerializableStaffContext | null>(null);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    authClient
      .getSession()
      .then((res: { data?: { user?: SessionUser | null } | null }) => {
        if (!cancelled && res?.data?.user) setResolvedUser(res.data.user);
      })
      .catch(() => {});

    getCurrentStaffContextAction().then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        setStaffCtx(res.data);
      } else if (res.error === 'NO_ORG_ACCESS') {
        router.replace('/onboarding');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const sessionUser: SessionUser | null = (session?.user as SessionUser | undefined) || resolvedUser;
  const doctorDisplayName =
    sessionUser?.name || sessionUser?.email?.split('@')[0] || (locale === 'ar' ? 'د. الطبيب' : 'Clinician');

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
  const [receptionBadgeCount, setReceptionBadgeCount] = useState(0);

  const loadPatientsAndStats = useCallback(async () => {
    try {
      const [pts, st] = await Promise.all([
        fetchPatientsAction(activeFilter, searchQuery, PAGE_SIZE + 1, 0),
        fetchClinicStatsAction(),
      ]);
      if (pts.length > PAGE_SIZE) {
        setHasMore(true);
        setPatients(pts.slice(0, PAGE_SIZE));
      } else {
        setHasMore(false);
        setPatients(pts);
      }
      setStats(st);
      setPageOffset(0);
    } catch (err) {
      console.error('Failed to load clinic data:', err);
    } finally {
      setIsLoadingPatients(false);
    }
  }, [activeFilter, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPatientsAndStats();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPatientsAndStats, workspaceVersion]);

  const orgId = staffCtx?.orgId || '';

  const refreshBadges = useCallback(async () => {
    if (!orgId) return;
    try {
      const [trialRes, autoRes, convRes] = await Promise.all([
        getCurrentOrgTrialAction(),
        fetchAutomationSnapshotAction(orgId),
        fetchInboxConversationsAction(orgId),
      ]);
      if (trialRes.success && trialRes.data) setTrial(trialRes.data);
      const pendingCnt = autoRes.success && autoRes.data ? autoRes.data.pendingActions.length : 0;
      const handoffCnt =
        convRes.success && convRes.data
          ? convRes.data.filter((c) => c.state === 'handed_off').length
          : 0;
      setReceptionBadgeCount(pendingCnt + handoffCnt);
    } catch {
      // ignore background badge refresh failures
    }
  }, [orgId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshBadges();
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshBadges, workspaceVersion]);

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

  const handleSwitchOrg = async (orgId: string) => {
    const res = await switchActiveOrgAction(orgId);
    if (res.success && res.data) {
      setStaffCtx(res.data);
      setWorkspaceVersion((v) => v + 1);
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
    await clearAllOfflineClinicData().catch(() => {});
    await authClient.signOut();
    router.push('/login');
  };

  const attentionCount = patients.filter(
    (p) => p.status === 'Needs review' || p.status === 'Critical'
  ).length;

  const canOpenSettings = Boolean(
    !staffCtx || staffCtx.permissions.canManageSettings || staffCtx.permissions.canManageTeam
  );

  return (
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full h-[100dvh] overflow-hidden flex flex-col">
      <AppFrame>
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
          receptionBadgeCount={receptionBadgeCount}
          trial={trial}
          availableOrgs={staffCtx?.availableOrgs}
          activeOrgId={staffCtx?.orgId}
          onSwitchOrg={handleSwitchOrg}
          canOpenSettings={canOpenSettings}
        />

        <main className="flex-1 p-3.5 sm:p-5 overflow-y-auto bg-[var(--color-canvas)]">
          {trial?.isExpired && (
            <div className="mb-4">
              <TrialBanner trial={trial} locale={locale} />
            </div>
          )}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${activeTab}-${workspaceVersion}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {activeTab === 'schedule' && (
                <ScheduleWorkspace
                  locale={locale}
                  canAccessClinical={staffCtx?.permissions.canAccessClinical ?? true}
                  onMutated={refreshBadges}
                />
              )}

              {activeTab === 'patients' && (
                <PatientsWorkspace
                  locale={locale}
                  orgId={staffCtx?.orgId}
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
                  onRefreshPatients={loadPatientsAndStats}
                />
              )}

              {activeTab === 'reception' && (
                <ReceptionWorkspace locale={locale} onMutated={refreshBadges} />
              )}

              {activeTab === 'ai' && (
                <AIAssistantWorkspace
                  locale={locale}
                  canCustomizeClinicRules={staffCtx?.permissions.canCustomizeClinicRules ?? true}
                  onClinicMutated={refreshBadges}
                />
              )}

              {activeTab === 'settings' && canOpenSettings && (
                <ClinicSettingsWorkspace
                  embedded
                  externalLocale={locale}
                  canManageSettings={staffCtx?.permissions.canManageSettings ?? true}
                  canManageTeam={staffCtx?.permissions.canManageTeam ?? true}
                />
              )}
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
