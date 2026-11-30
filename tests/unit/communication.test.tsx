import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import {
  sendWhatsAppMessage,
  sendTelegramMessage,
  renderTemplate,
  CLINICAL_MESSAGE_TEMPLATES,
} from '@/data/messagingAdapters';
import {
  getPatientMessages,
  sendChatMessage,
  dispatchExternalNotification,
} from '@/data/repository';
import { CommunicationModal } from '@/components/communication/CommunicationModal';
import type { Patient } from '@/data/types';
import { en } from '@/i18n/en';

afterEach(() => {
  cleanup();
});

const mockPatient: Patient = {
  id: 'p-comm-test',
  orgId: 'org-nile',
  mrn: 'MRN-COMM-001',
  name: 'Amr El-Gohary',
  sex: 'Male',
  age: 42,
  dateOfBirth: '1984-03-22',
  phone: '+20 102 345 6789',
  status: 'Needs review',
  primaryConcern: 'Cardiovascular risk evaluation',
  socialHistory: 'Non-smoker',
  carePlan: 'Hypertension monitoring',
  lastVisitDate: '2026-10-10',
  createdAt: '2026-01-15T08:00:00Z',
  updatedAt: '2026-10-10T11:00:00Z',
};

describe('Phase L3: In-App Communication & WhatsApp/Telegram Adapters (PACK.md §11)', () => {
  /* ========================================================================= */
  /* 1. Messaging Adapters & Law 151/2020 Consent Enforcement                  */
  /* ========================================================================= */
  describe('Outbound Messaging Adapters (WhatsApp & Telegram)', () => {
    it('contains standard clinical templates with English and Arabic translations', () => {
      expect(CLINICAL_MESSAGE_TEMPLATES.appointment_reminder).toBeDefined();
      expect(CLINICAL_MESSAGE_TEMPLATES.lab_ready).toBeDefined();
      expect(CLINICAL_MESSAGE_TEMPLATES.medication_refill).toBeDefined();
      expect(CLINICAL_MESSAGE_TEMPLATES.care_plan_checkin).toBeDefined();

      const renderedEn = renderTemplate('appointment_reminder', 'en', {
        patientName: 'Amr',
        clinicName: 'Nile Clinic',
        appointmentDate: 'Wednesday 10:00 AM',
      });
      expect(renderedEn).toContain('Hello Amr');
      expect(renderedEn).toContain('Nile Clinic');

      const renderedAr = renderTemplate('appointment_reminder', 'ar', {
        patientName: 'عمرو',
        clinicName: 'عيادة النيل',
        appointmentDate: 'الأربعاء 10:00 ص',
      });
      expect(renderedAr).toContain('مرحباً عمرو');
      expect(renderedAr).toContain('عيادة النيل');
    });

    it('WhatsApp: enforces patient consent under Egypt PDPL Law 151/2020', async () => {
      await expect(
        sendWhatsAppMessage({
          recipientPhone: '+201023456789',
          content: 'Hello patient',
          consentObtained: false,
        })
      ).rejects.toThrow(/Law 151\/2020/i);
    });

    it('WhatsApp: dispatches message and returns external ID and delivered status when consent obtained', async () => {
      const res = await sendWhatsAppMessage({
        recipientPhone: '+201023456789',
        templateName: 'appointment_reminder',
        templateParams: {
          patientName: 'Amr',
          clinicName: 'Nile Clinic',
          appointmentDate: '24 Oct 2026',
        },
        consentObtained: true,
      });

      expect(res.success).toBe(true);
      expect(res.channel).toBe('whatsapp');
      expect(res.deliveryStatus).toBe('delivered');
      expect(res.messageId).toMatch(/^wamid\./);
      expect(res.externalPayload).toHaveProperty('messaging_product', 'whatsapp');
    });

    it('Telegram: enforces patient consent under Egypt PDPL Law 151/2020', async () => {
      await expect(
        sendTelegramMessage({
          chatId: '@amr_patient',
          content: 'Hello patient',
          consentObtained: false,
        })
      ).rejects.toThrow(/Law 151\/2020/i);
    });

    it('Telegram: dispatches message and returns external ID and delivered status when consent obtained', async () => {
      const res = await sendTelegramMessage({
        chatId: '@amr_patient',
        content: 'Your prescription is ready.',
        consentObtained: true,
      });

      expect(res.success).toBe(true);
      expect(res.channel).toBe('telegram');
      expect(res.deliveryStatus).toBe('delivered');
      expect(res.messageId).toMatch(/^tg_msg_/);
    });
  });

  /* ========================================================================= */
  /* 2. Repository & Action Persistence Tests                                  */
  /* ========================================================================= */
  describe('Message Thread Repository Persistence', () => {
    it('creates and retrieves in-app messages for patient', async () => {
      const sent = await sendChatMessage({
        patientId: mockPatient.id,
        senderRole: 'doctor',
        senderName: 'Dr. Tarek',
        channel: 'in_app',
        content: 'Clinical check-in: blood pressure status',
      });

      expect(sent.id).toBeDefined();
      expect(sent.patientId).toBe(mockPatient.id);
      expect(sent.status).toBe('delivered');

      const messages = await getPatientMessages(mockPatient.id);
      expect(messages.some((m) => m.id === sent.id)).toBe(true);
    });

    it('dispatches external WhatsApp notification and saves to patient thread', async () => {
      const res = await dispatchExternalNotification({
        patientId: mockPatient.id,
        channel: 'whatsapp',
        templateName: 'lab_ready',
        templateParams: {
          testName: 'Lipid Panel',
        },
        recipientPhone: mockPatient.phone,
        consentObtained: true,
      });

      expect(res.success).toBe(true);
      expect(res.message.channel).toBe('whatsapp');
      expect(res.message.metadata?.consentObtained).toBe(true);

      const messages = await getPatientMessages(mockPatient.id);
      expect(messages.some((m) => m.id === res.message.id)).toBe(true);
    });
  });

  /* ========================================================================= */
  /* 3. Communication Drawer UI Component Tests                                */
  /* ========================================================================= */
  describe('Communication Modal / Drawer UI', () => {
    it('renders channel selector with In-App, WhatsApp, and Telegram', () => {
      render(
        <CommunicationModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      expect(screen.getByTestId('channel-pill-in-app')).toBeInTheDocument();
      expect(screen.getByTestId('channel-pill-whatsapp')).toBeInTheDocument();
      expect(screen.getByTestId('channel-pill-telegram')).toBeInTheDocument();
    });

    it('shows Law 151/2020 consent requirement when switching to WhatsApp', async () => {
      render(
        <CommunicationModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      await act(async () => {
        fireEvent.click(screen.getByTestId('channel-pill-whatsapp'));
      });
      expect(screen.getByText(/Law 151\/2020/i)).toBeInTheDocument();
      expect(screen.getByTestId('consent-checkbox-law151')).toBeInTheDocument();
    });

    it('populates composer when clicking clinical template pills', async () => {
      render(
        <CommunicationModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      const apptTemplateBtn = screen.getByTestId('template-pill-appointment');
      await act(async () => {
        fireEvent.click(apptTemplateBtn);
      });

      const textarea = screen.getByTestId('chat-input-textarea') as HTMLTextAreaElement;
      expect(textarea.value).toContain('Hello Amr El-Gohary');
      expect(textarea.value).toContain('consultation');
    });

    it('allows typing and sending a clinical message in-app', async () => {
      render(
        <CommunicationModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      const textarea = screen.getByTestId('chat-input-textarea');
      await act(async () => {
        fireEvent.change(textarea, { target: { value: 'Please update your dosage schedule.' } });
      });

      const sendBtn = screen.getByTestId('chat-send-button');
      await act(async () => {
        fireEvent.click(sendBtn);
      });

      expect(screen.getAllByText('Please update your dosage schedule.').length).toBeGreaterThan(0);
    });
  });
});
