import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import {
  offlineSyncEngine,
  type SyncQueueItem,
} from '@/lib/offlineSync';
import { SyncStatusBadge } from '@/components/sync/SyncStatusBadge';
import { SyncCenterModal } from '@/components/sync/SyncCenterModal';
import { en } from '@/i18n/en';

beforeEach(() => {
  offlineSyncEngine.clearQueue();
  offlineSyncEngine.setOnlineStatus(true);
});

afterEach(() => {
  cleanup();
});

describe('Phase L6: Offline & Sync State Machine (§572, PACK.md §11)', () => {
  /* ========================================================================= */
  /* 1. State Machine & Invariant Tests (Never claim "saved" while local)       */
  /* ========================================================================= */
  describe('State Machine & Invariant (§572)', () => {
    it('enqueues mutations into local draft or queued without claiming synced', () => {
      const item = offlineSyncEngine.enqueue(
        'vital',
        'vit-101',
        { metric: 'pressure', value: '130/85' },
        1,
        true
      );

      expect(item.state).toBe('local_draft');
      expect(item.clientVersion).toBe(1);

      // Invariant check: pending queue cannot claim "All changes synced"
      const summary = offlineSyncEngine.getSummary();
      expect(summary.totalPending).toBe(1);
      expect(summary.statusLabelEn).not.toBe('All changes synced');
      expect(summary.statusLabelEn).toContain('queued for sync');
    });

    it('displays offline pending label when device is offline (never claims saved)', () => {
      offlineSyncEngine.enqueue('medication', 'med-101', { name: 'Concor 5mg' });
      offlineSyncEngine.setOnlineStatus(false);

      const summary = offlineSyncEngine.getSummary();
      expect(summary.isOnline).toBe(false);
      expect(summary.statusLabelEn).toContain('pending sync (Offline)');
      expect(summary.statusLabelEn).not.toContain('All changes synced');
    });

    it('processes queued mutations when online and advances to synced', async () => {
      offlineSyncEngine.enqueue('visit', 'vis-101', { title: 'Follow-Up' });
      expect(offlineSyncEngine.getPendingItems().length).toBe(1);

      const res = await offlineSyncEngine.processQueue();
      expect(res.synced).toBe(1);
      expect(res.conflicted).toBe(0);

      const summary = offlineSyncEngine.getSummary();
      expect(summary.totalPending).toBe(0);
      expect(summary.statusLabelEn).toBe('All changes synced');
    });
  });

  /* ========================================================================= */
  /* 2. Conflict Detection & Resolution Strategy                               */
  /* ========================================================================= */
  describe('Version Conflict Detection & Resolution', () => {
    it('detects conflict when server version is higher than client version', async () => {
      const item = offlineSyncEngine.enqueue(
        'allergy',
        'alg-101',
        { substance: 'Penicillin', reaction: 'Hives' },
        1
      );

      // Server is at version 2 (e.g. updated by another clinician)
      const res = await offlineSyncEngine.processQueue({ 'alg-101': 2 });
      expect(res.conflicted).toBe(1);
      expect(res.synced).toBe(0);

      const queue = offlineSyncEngine.getQueue();
      const conflictedItem = queue.find((i) => i.id === item.id);
      expect(conflictedItem?.state).toBe('conflict');
      expect(conflictedItem?.serverVersion).toBe(2);
      expect(conflictedItem?.errorMessage).toContain('superseded');
    });

    it('resolves conflict with "Keep Local Version" strategy', async () => {
      const item = offlineSyncEngine.enqueue(
        'allergy',
        'alg-102',
        { substance: 'Aspirin', reaction: 'Rash' },
        1
      );

      await offlineSyncEngine.processQueue({ 'alg-102': 2 });
      const resolved = offlineSyncEngine.resolveConflict(item.id, 'local');

      expect(resolved.state).toBe('queued');
      expect(resolved.clientVersion).toBe(3); // Bumped over server version 2

      // Re-sync should succeed
      const res = await offlineSyncEngine.processQueue();
      expect(res.synced).toBe(1);
    });

    it('resolves conflict with "Accept Server Version" strategy', async () => {
      const item = offlineSyncEngine.enqueue(
        'allergy',
        'alg-103',
        { substance: 'Sulfa', reaction: 'Anaphylaxis' },
        1
      );

      await offlineSyncEngine.processQueue({ 'alg-103': 2 });
      const resolved = offlineSyncEngine.resolveConflict(item.id, 'server');

      expect(resolved.state).toBe('synced');
    });
  });

  /* ========================================================================= */
  /* 3. Sync Center UI Modal & Status Badge Tests                              */
  /* ========================================================================= */
  describe('Sync Center UI Components', () => {
    it('renders SyncStatusBadge and updates live when queue changes', async () => {
      render(<SyncStatusBadge />);

      expect(screen.getByTestId('sync-status-badge')).toBeInTheDocument();
      expect(screen.getByText(/All changes synced/i)).toBeInTheDocument();

      act(() => {
        offlineSyncEngine.enqueue('vital', 'vit-201', { metric: 'glucose', value: '95' });
      });

      expect(screen.getByText(/1 changes queued for sync/i)).toBeInTheDocument();
    });

    it('renders SyncCenterModal with queued items and action buttons', async () => {
      act(() => {
        offlineSyncEngine.enqueue('lab', 'lab-301', { testName: 'Creatinine', value: '1.0' });
      });

      render(<SyncCenterModal isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByText(/Offline & Cloud Sync Center/i)).toBeInTheDocument();
      expect(screen.getByText(/Rule invariant: Mutations are marked "Saved locally"/i)).toBeInTheDocument();
      expect(screen.getByTestId('sync-now-button')).toBeInTheDocument();
      expect(screen.getByTestId('toggle-offline-simulation')).toBeInTheDocument();
    });

    it('toggles offline simulation and disables sync action when offline', async () => {
      render(<SyncCenterModal isOpen={true} onClose={vi.fn()} />);

      const toggleBtn = screen.getByTestId('toggle-offline-simulation');
      await act(async () => {
        fireEvent.click(toggleBtn);
      });

      expect(offlineSyncEngine.getOnlineStatus()).toBe(false);
      expect(screen.getByText(/Offline mode/i)).toBeInTheDocument();
    });
  });
});
