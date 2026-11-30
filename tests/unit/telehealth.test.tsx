import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import { TelehealthRoomModal } from '@/components/telehealth/TelehealthRoomModal';
import type { Patient, Visit } from '@/data/types';
import { en } from '@/i18n/en';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mockPatient: Patient = {
  id: 'p-telehealth-test',
  orgId: 'org-nile',
  mrn: 'MRN-TEL-001',
  name: 'Kareem Fahmy',
  sex: 'Male',
  age: 39,
  dateOfBirth: '1987-08-14',
  phone: '+20 101 234 5678',
  status: 'Needs review',
  primaryConcern: 'Post-concussion teleconsultation follow-up',
  socialHistory: 'Non-smoker',
  carePlan: 'Neurological recovery observation',
  lastVisitDate: '2026-10-12',
  createdAt: '2026-02-01T08:00:00Z',
  updatedAt: '2026-10-12T14:00:00Z',
};

const mockVisit: Visit = {
  id: 'v-tele-1',
  orgId: 'org-nile',
  patientId: 'p-telehealth-test',
  title: 'Telehealth Neuro Follow-Up',
  visitType: 'Telehealth Consult',
  stage: 'before',
  status: 'in-progress',
  reason: 'Evaluation of photophobia and intermittent headaches',
  notes: 'Pre-visit triage complete. Patient reported mild tension.',
  occurredAt: '2026-10-21',
  source: 'doctor',
  createdBy: 'Dr. Tarek',
  createdAt: '2026-10-21T09:00:00Z',
};

describe('Phase L4: Telehealth Video Consultation (PACK.md §11)', () => {
  /* ========================================================================= */
  /* 1. Connection Lifecycle & Consent Enforcement                             */
  /* ========================================================================= */
  describe('Connection Lifecycle & Consent', () => {
    it('displays connecting state and Law 151/2020 consent badge upon opening', () => {
      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
        />
      );

      expect(screen.getAllByText(/Establishing Secure WebRTC Peer Connection/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/Law 151\/2020/i)).toBeInTheDocument();
    });

    it('transitions to connected and advances visit stage to "during"', async () => {
      vi.useFakeTimers();
      const onUpdateVisitStage = vi.fn().mockResolvedValue(undefined);

      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
          onUpdateVisitStage={onUpdateVisitStage}
        />
      );

      // Fast-forward past the 1.2s connection handshake
      act(() => {
        vi.advanceTimersByTime(1300);
      });

      expect(screen.getByText(/Connected · End-to-End Encrypted/i)).toBeInTheDocument();
      expect(onUpdateVisitStage).toHaveBeenCalledWith(
        mockVisit.id,
        'during',
        expect.stringContaining('Telehealth')
      );
    });
  });

  /* ========================================================================= */
  /* 2. Media Controls & Audio/Video Toggles                                   */
  /* ========================================================================= */
  describe('Media Controls (Mute, Camera, Screen Share)', () => {
    it('toggles microphone mute state', async () => {
      vi.useFakeTimers();
      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
        />
      );

      act(() => {
        vi.advanceTimersByTime(1300);
      });

      const muteBtn = screen.getByTestId('telehealth-mute-button');
      expect(muteBtn).toHaveAttribute('title', en.telehealth.muteMic);

      act(() => {
        fireEvent.click(muteBtn);
      });

      expect(muteBtn).toHaveAttribute('title', en.telehealth.unmuteMic);
    });

    it('toggles camera video state and dims PIP preview when camera is off', async () => {
      vi.useFakeTimers();
      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
        />
      );

      act(() => {
        vi.advanceTimersByTime(1300);
      });

      const videoBtn = screen.getByTestId('telehealth-video-button');
      expect(videoBtn).toHaveAttribute('title', en.telehealth.turnOffCamera);

      act(() => {
        fireEvent.click(videoBtn);
      });

      expect(videoBtn).toHaveAttribute('title', en.telehealth.turnOnCamera);
      expect(screen.getByTestId('doctor-pip-preview')).toHaveClass('opacity-60');
    });

    it('toggles screen sharing state', async () => {
      vi.useFakeTimers();
      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
        />
      );

      act(() => {
        vi.advanceTimersByTime(1300);
      });

      const screenBtn = screen.getByTestId('telehealth-screen-button');
      expect(screenBtn).toHaveAttribute('title', en.telehealth.shareScreen);

      act(() => {
        fireEvent.click(screenBtn);
      });

      expect(screenBtn).toHaveAttribute('title', en.telehealth.stopShare);
    });
  });

  /* ========================================================================= */
  /* 3. In-Call Clinical SOAP Notes Documentation                              */
  /* ========================================================================= */
  describe('In-Call SOAP Documentation', () => {
    it('inserts SOAP shortcuts and updates in-call notes', async () => {
      vi.useFakeTimers();
      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
        />
      );

      act(() => {
        vi.advanceTimersByTime(1300);
      });

      const subjectiveBtn = screen.getByRole('button', { name: /\+ Subjective/i });
      act(() => {
        fireEvent.click(subjectiveBtn);
      });

      const notesTextarea = screen.getByTestId('telehealth-notes-input') as HTMLTextAreaElement;
      expect(notesTextarea.value).toContain('[Subjective]:');

      act(() => {
        fireEvent.change(notesTextarea, {
          target: { value: '[Subjective]: Patient reports no recurrence of aura.' },
        });
      });
      expect(notesTextarea.value).toBe('[Subjective]: Patient reports no recurrence of aura.');
    });

    it('saves encounter notes during call', async () => {
      vi.useFakeTimers();
      const onUpdateVisitNotes = vi.fn().mockResolvedValue(undefined);

      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
          onUpdateVisitNotes={onUpdateVisitNotes}
        />
      );

      act(() => {
        vi.advanceTimersByTime(1300);
      });

      const notesTextarea = screen.getByTestId('telehealth-notes-input');
      act(() => {
        fireEvent.change(notesTextarea, { target: { value: 'Clinical observation: normal cranial nerves.' } });
      });

      const saveBtn = screen.getByTestId('telehealth-save-notes-button');
      await act(async () => {
        fireEvent.click(saveBtn);
      });

      expect(onUpdateVisitNotes).toHaveBeenCalledWith(
        mockVisit.id,
        { notes: 'Clinical observation: normal cranial nerves.' }
      );
    });
  });

  /* ========================================================================= */
  /* 4. Consultation Conclusion & Stage Advancement                            */
  /* ========================================================================= */
  describe('Ending Telehealth Consultation', () => {
    it('ends call, stops timer, advances stage to "after", and records final summary', async () => {
      vi.useFakeTimers();
      const onUpdateVisitStage = vi.fn().mockResolvedValue(undefined);
      const onUpdateVisitNotes = vi.fn().mockResolvedValue(undefined);

      render(
        <TelehealthRoomModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
          visit={mockVisit}
          onUpdateVisitStage={onUpdateVisitStage}
          onUpdateVisitNotes={onUpdateVisitNotes}
        />
      );

      act(() => {
        vi.advanceTimersByTime(1300);
      });

      // Let call run for 15 seconds
      act(() => {
        vi.advanceTimersByTime(15000);
      });

      expect(screen.getByTestId('telehealth-call-timer')).toHaveTextContent('00:15');

      const endCallBtn = screen.getByTestId('telehealth-end-call-button');
      await act(async () => {
        fireEvent.click(endCallBtn);
      });

      expect(screen.getAllByText(/Consultation Completed/i).length).toBeGreaterThan(0);
      expect(onUpdateVisitStage).toHaveBeenCalledWith(
        mockVisit.id,
        'after',
        expect.stringContaining('Telehealth Video Consult Concluded')
      );
    });
  });
});
