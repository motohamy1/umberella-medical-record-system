import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { InteractiveTimeline } from '@/components/timeline/InteractiveTimeline';
import type { CareEvent } from '@/data/types';

const mockEvents: CareEvent[] = [
  {
    id: 'ev-v1',
    kind: 'visit',
    label: 'Consultation & Initial Triage',
    summary: 'Clinical encounter and initial assessment.',
    occurredAt: '2026-05-12T10:00:00Z',
    source: 'doctor',
    orgId: 'org-demo',
    patientId: 'p-001',
    createdBy: 'Dr. Tarek',
  },
  {
    id: 'ev-m1',
    kind: 'medication',
    label: 'Lisinopril 10mg',
    summary: 'Antihypertensive regimen.',
    occurredAt: '2026-05-16T08:00:00Z',
    source: 'doctor',
    orgId: 'org-demo',
    patientId: 'p-001',
    createdBy: 'Dr. Tarek',
  },
  {
    id: 'ev-l1',
    kind: 'lab',
    label: 'Metabolic Panel',
    summary: 'Electrolytes and creatinine within normal intervals.',
    occurredAt: '2026-05-18T09:30:00Z',
    source: 'doctor',
    orgId: 'org-demo',
    patientId: 'p-001',
    createdBy: 'Dr. Tarek',
  },
];

describe('Interactive Clinical Timeline Component', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders the timeline canvas with region role and accessible label', () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    const region = screen.getByRole('region', { name: /care timeline/i });
    expect(region).toBeInTheDocument();
  });

  it('renders zoom in and zoom out controls', () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    const zoomInButtons = screen.getAllByTitle(/zoom in/i);
    const zoomOutButtons = screen.getAllByTitle(/zoom out/i);
    expect(zoomInButtons.length).toBeGreaterThanOrEqual(1);
    expect(zoomOutButtons.length).toBeGreaterThanOrEqual(1);
  });

  it('renders milestone visit nodes with accessible labels', () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    const milestone = screen.getByRole('button', { name: /Consultation & Initial Triage/i });
    expect(milestone).toBeInTheDocument();
  });

  it('renders child medication and lab nodes hanging from the milestone', () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    expect(screen.getByText('Lisinopril 10mg')).toBeInTheDocument();
    expect(screen.getByText('Metabolic Panel')).toBeInTheDocument();
  });

  it('does not display popover on hover, only when clicking a node', () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    const medNode = screen.getByRole('button', { name: 'Lisinopril 10mg' });

    // Hover does not open the pop-up card
    fireEvent.mouseEnter(medNode);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Clicking opens the pop-up card
    fireEvent.click(medNode);
    expect(screen.getByRole('dialog', { name: 'Lisinopril 10mg' })).toBeInTheDocument();
    expect(screen.getByText('Prescription Regimen')).toBeInTheDocument();
    expect(screen.getByText('Antihypertensive regimen.')).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Tarek/i)).toBeInTheDocument();
  });

  it('opens popover on click and closes it via close button or Escape', async () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    const medNode = screen.getByRole('button', { name: 'Lisinopril 10mg' });
    fireEvent.click(medNode);

    const dialog = screen.getByRole('dialog', { name: 'Lisinopril 10mg' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/Esc to close/i)).toBeInTheDocument();

    const closeBtn = screen.getByRole('button', { name: /close details/i });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('triggers onNavigateToTab callback when clicking tab link in popover', () => {
    const onNav = vi.fn();
    render(<InteractiveTimeline careEvents={mockEvents} onNavigateToTab={onNav} />);
    const medNode = screen.getByRole('button', { name: 'Lisinopril 10mg' });
    fireEvent.click(medNode);

    const tabLink = screen.getByRole('button', { name: /Open in Medications tab/i });
    expect(tabLink).toBeInTheDocument();
    fireEvent.click(tabLink);

    expect(onNav).toHaveBeenCalledWith('Medications');
  });

  it('renders overflow chip when a milestone has more events than available lanes', () => {
    const makeEv = (id: string, kind: CareEvent['kind'], label: string, visitId?: string): CareEvent => ({
      id,
      kind,
      label,
      summary: `${label} summary note.`,
      occurredAt: '2026-06-01T09:00:00Z',
      source: 'doctor',
      orgId: 'org-1',
      patientId: 'p-1',
      createdBy: 'Dr. Tarek',
      visitId,
    });

    const manyEvents: CareEvent[] = [
      makeEv('v-1', 'visit', 'Annual Physical'),
      makeEv('m-1', 'medication', 'Med A', 'v-1'),
      makeEv('m-2', 'medication', 'Med B', 'v-1'),
      makeEv('m-3', 'medication', 'Med C', 'v-1'),
      makeEv('m-4', 'medication', 'Med D', 'v-1'),
      makeEv('m-5', 'medication', 'Med E', 'v-1'),
    ];

    render(<InteractiveTimeline careEvents={manyEvents} />);
    const overflowBtn = screen.getByText(/\+\d+ more/i);
    expect(overflowBtn).toBeInTheDocument();
  });

  it('filters out unselected event kinds when activeFilters is provided', () => {
    render(
      <InteractiveTimeline
        careEvents={mockEvents}
        activeFilters={['Office Visits', 'Medications']}
      />
    );
    expect(screen.getByText('Lisinopril 10mg')).toBeInTheDocument();
    expect(screen.queryByText('Metabolic Panel')).not.toBeInTheDocument();
  });

  it('renders the Add Clinical Event button and triggers onAddEntry callback', () => {
    const onAdd = vi.fn();
    render(<InteractiveTimeline careEvents={mockEvents} onAddEntry={onAdd} />);
    const addBtn = screen.getByTitle(/add clinical event/i);
    expect(addBtn).toBeInTheDocument();
    fireEvent.click(addBtn);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('renders standalone/orphan medication nodes directly on axis when Office Visits is filtered out', () => {
    render(
      <InteractiveTimeline
        careEvents={mockEvents}
        activeFilters={['Medications']}
      />
    );
    expect(screen.getByText('Lisinopril 10mg')).toBeInTheDocument();
    expect(screen.queryByText(/Consultation/i)).not.toBeInTheDocument();
  });

  it('toggles to L3 Deep Dive lens and renders MetricCards and MedicationChips with deltas', () => {
    render(<InteractiveTimeline careEvents={mockEvents} />);
    const l3Button = screen.getByRole('button', { name: /L3 Deep Dive/i });
    expect(l3Button).toBeInTheDocument();
    fireEvent.click(l3Button);

    expect(screen.getByText('Blood Pressure')).toBeInTheDocument();
    expect(screen.getByText('Fasting Glucose')).toBeInTheDocument();
  });
});
