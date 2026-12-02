import { describe, it, expect } from 'vitest';
import { heuristicExtractIntent } from '@/modules/bot/intent';
import { whatsappAdapter } from '@/modules/channels/whatsapp';
import { telegramAdapter } from '@/modules/channels/telegram';
import {
  adjustBlockStartWithMagneticBorrow,
  borrowMinutesFromPreviousHour,
  buildVerticalDayGrid,
  getAbsEnd,
  getAbsStart,
  resizeBlockWithAutoRipple,
} from '@/modules/registration/scheduleEngine';
import { buildPostgresTimelineProjection } from '@/modules/scheduling/timelineAdapter';

describe('V3 WhatsApp/Telegram Voice, Dependent Detection & Postgres Timeline Adapter', () => {
  it('detects Egyptian family dependent bookings in WhatsApp messages', () => {
    const childBook = heuristicExtractIntent('عايز أحجز كشف لابني يوسف يوم الخميس');
    expect(childBook.intent).toBe('book');
    expect(childBook.dependentRelation).toBe('child');
    expect(childBook.dependentName).toBe('يوسف');
    expect(childBook.preferredWeekday).toBe(4);

    const parentBook = heuristicExtractIntent('عايزة أحجز كشف لوالدي');
    expect(parentBook.dependentRelation).toBe('parent');
  });

  it('extracts voice note metadata from WhatsApp & Telegram webhooks', () => {
    const waVoice = whatsappAdapter.receive({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'Dr. Kareem' } }],
                messages: [
                  {
                    id: 'wamid-1',
                    from: '201001234567',
                    timestamp: '1764600000',
                    type: 'audio',
                    audio: { id: 'media-999', mime_type: 'audio/ogg; codecs=opus', voice: true },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(waVoice?.audioMediaId).toBe('media-999');
    expect(waVoice?.senderPhone).toBe('+201001234567');

    const tgVoice = telegramAdapter.receive({
      message: {
        message_id: 77,
        date: 1764600000,
        voice: { file_id: 'tg-voice-1', mime_type: 'audio/ogg' },
        chat: { id: 12345 },
        from: { id: 12345, first_name: 'Kareem' },
      },
    });
    expect(tgVoice?.audioMediaId).toBe('tg-voice-1');
  });

  it('projects real Postgres DayBoardSnapshot onto VerticalDayTimeline grid cleanly', () => {
    const proj = buildPostgresTimelineProjection({
      orgId: 'org-1',
      branchId: 'br-1',
      board: {
        dateKey: '2026-12-01',
        generatedAt: '2026-12-01T16:00:00Z',
        sessions: [],
        appointments: [
          {
            id: 'apt-1',
            providerId: 'prv-1',
            branchId: 'br-1',
            visitTypeId: 'vt-1',
            visitTypeNameAr: 'كشف',
            visitTypeNameEn: 'Consult',
            visitTypeColor: '#00C2CB',
            visitTypePriceEgp: 400,
            contactId: 'ct-1',
            patientId: 'pat-1',
            contactName: 'منى علي',
            contactPhone: '+201001112233',
            dependentName: null,
            dependentRelation: null,
            chiefComplaint: null,
            bookingMode: 'slots',
            startAt: '2026-12-01T16:00:00Z', // 18:00 Cairo
            endAt: '2026-12-01T16:20:00Z',
            expectedStartAt: '2026-12-01T16:00:00Z',
            expectedDurationMin: 20,
            queueNumber: null,
            status: 'in_visit',
            confirmationState: 'confirmed',
            isUrgent: false,
            source: 'whatsapp',
            notes: null,
            actualStart: '2026-12-01T16:00:00Z',
            actualEnd: null,
            patientConfirmedAt: '2026-12-01T10:00:00Z',
            reminder24hSentAt: null,
            reminder2hSentAt: null,
            twoAheadNotifiedAt: null,
            nextTurnNotifiedAt: null,
          },
        ],
      },
      workingHours: [
        {
          id: 'wh-1',
          orgId: 'org-1',
          providerId: 'prv-1',
          branchId: 'br-1',
          weekday: 2, // Tuesday 2026-12-01
          startTime: '18:00',
          endTime: '21:00',
          bookingMode: 'slots',
          capacity: 20,
        },
      ],
      visitTypes: [],
      automation: {
        botAutonomyLevel: 2,
        remindersEnabled: true,
        reminderHoursBefore: 24,
        notifyOnDelay: true,
        delayThresholdMin: 20,
        followupPolicyMode: 'custom_price',
        followupPriceEgp: 150,
        reminder24hEnabled: true,
        reminder2hEnabled: true,
        queueTwoAheadEnabled: true,
        queueNextEnabled: true,
        staffMobileBriefEnabled: false,
        staffEndOfShiftDigestEnabled: true,
        secretaryCanViewClinical: false,
        botWelcomeAr: null,
        botWelcomeEn: null,
      },
    });

    expect(proj.startHour).toBe(18);
    expect(proj.endHour).toBe(20);
    expect(proj.blocks).toHaveLength(1);
    expect(proj.blocks[0].hourSlot).toBe(18);
    expect(proj.blocks[0].queueStatus).toBe('in_progress');
    expect(proj.doorQueue.activeBlock?.id).toBe('apt-1');
  });

  it('uses scheduled durationMin instead of inflated EMA so consecutive cards never overlap, and magnetically ripples & stretches without gaps', () => {
    const baseAppt = {
      providerId: 'prv-1',
      branchId: 'br-1',
      visitTypeId: 'vt-1',
      visitTypeNameAr: 'كشف',
      visitTypeNameEn: 'Consult',
      visitTypeColor: '#00C2CB',
      visitTypePriceEgp: 400,
      contactId: 'ct-1',
      patientId: 'pat-1',
      contactPhone: '+201001112233',
      dependentName: null,
      dependentRelation: null,
      chiefComplaint: null,
      bookingMode: 'hybrid' as const,
      expectedDurationMin: 22, // inflated historical EMA should NOT overlap 15m slots
      durationMin: 15,
      status: 'booked' as const,
      confirmationState: 'confirmed' as const,
      isUrgent: false,
      source: 'whatsapp',
      notes: null,
      actualStart: null,
      actualEnd: null,
      patientConfirmedAt: null,
      reminder24hSentAt: null,
      reminder2hSentAt: null,
      twoAheadNotifiedAt: null,
      nextTurnNotifiedAt: null,
    };

    const proj = buildPostgresTimelineProjection({
      orgId: 'org-1',
      branchId: 'br-1',
      board: {
        dateKey: '2026-12-01',
        generatedAt: '2026-12-01T16:00:00Z',
        sessions: [],
        appointments: [
          {
            ...baseAppt,
            id: 'a-1',
            contactName: 'Patient 1',
            queueNumber: 1,
            startAt: '2026-12-01T17:50:00+02:00',
            endAt: '2026-12-01T18:05:00+02:00',
            expectedStartAt: '2026-12-01T17:50:00+02:00',
          },
          {
            ...baseAppt,
            id: 'a-2',
            contactName: 'Patient 2',
            queueNumber: 2,
            startAt: '2026-12-01T18:05:00+02:00',
            endAt: '2026-12-01T18:20:00+02:00',
            expectedStartAt: '2026-12-01T18:05:00+02:00',
          },
          {
            ...baseAppt,
            id: 'a-3',
            contactName: 'Patient 3',
            queueNumber: 3,
            startAt: '2026-12-01T18:20:00+02:00',
            endAt: '2026-12-01T18:35:00+02:00',
            expectedStartAt: '2026-12-01T18:20:00+02:00',
          },
        ],
      },
      workingHours: [
        {
          id: 'wh-1',
          orgId: 'org-1',
          providerId: 'prv-1',
          branchId: 'br-1',
          weekday: 2,
          startTime: '17:00',
          endTime: '21:00',
          bookingMode: 'hybrid',
          capacity: 20,
        },
      ],
      visitTypes: [],
      automation: {
        botAutonomyLevel: 2,
        remindersEnabled: true,
        reminderHoursBefore: 24,
        notifyOnDelay: true,
        delayThresholdMin: 20,
        followupPolicyMode: 'custom_price',
        followupPriceEgp: 150,
        reminder24hEnabled: true,
        reminder2hEnabled: true,
        queueTwoAheadEnabled: true,
        queueNextEnabled: true,
        staffMobileBriefEnabled: false,
        staffEndOfShiftDigestEnabled: true,
        secretaryCanViewClinical: false,
        botWelcomeAr: null,
        botWelcomeEn: null,
      },
    });

    // 1. Consecutive 15m cards use 15m duration (0 overlap on grid slices)
    const grid = buildVerticalDayGrid(proj.blocks, proj.startHour, proj.endHour);
    for (const row of grid) {
      const sorted = [...row.slices].sort((x, y) => x.sliceStartMin - y.sliceStartMin);
      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i].sliceStartMin).toBeGreaterThanOrEqual(sorted[i - 1].sliceEndMin);
      }
    }

    // 2. Resizing a-1 from 15m to 30m magnetically pushes a-2 and a-3 forward with 0 overlaps
    const afterResize = resizeBlockWithAutoRipple(proj.blocks, 'a-1', 30, proj.startHour, proj.endHour);
    const r1 = afterResize.find((b) => b.id === 'a-1')!;
    const r2 = afterResize.find((b) => b.id === 'a-2')!;
    const r3 = afterResize.find((b) => b.id === 'a-3')!;
    expect(r1.durationMin).toBe(30);
    expect(getAbsStart(r2)).toBeGreaterThanOrEqual(getAbsEnd(r1));
    expect(getAbsStart(r3)).toBeGreaterThanOrEqual(getAbsEnd(r2));

    // 3. Pulling start 5m earlier with stretch_start widens a-1 (15m -> 20m) keeping end time fixed (0 gap)
    const origA1End = getAbsEnd(proj.blocks.find((b) => b.id === 'a-1')!);
    const afterStretch = adjustBlockStartWithMagneticBorrow(
      proj.blocks,
      'a-1',
      getAbsStart(proj.blocks.find((b) => b.id === 'a-1')!) - 5,
      'stretch_start',
      proj.startHour,
      proj.endHour
    );
    const stretchedA1 = afterStretch.find((b) => b.id === 'a-1')!;
    expect(stretchedA1.durationMin).toBe(20);
    expect(getAbsEnd(stretchedA1)).toBe(origA1End);

    // 4. Borrowing from previous hour pulls a block at 18:00 backward into 17:45 trailing slack
    const rowBlocks = [
      { ...proj.blocks[0], id: 'b-17', hourSlot: 17, startMin: 0, durationMin: 45 },
      { ...proj.blocks[1], id: 'b-18', hourSlot: 18, startMin: 0, durationMin: 15 },
    ];
    const afterBorrow = borrowMinutesFromPreviousHour(rowBlocks, 18, 15, 17, 20);
    const pulled = afterBorrow.find((b) => b.id === 'b-18')!;
    expect(pulled.hourSlot).toBe(17);
    expect(pulled.startMin).toBe(45);
  });
});
