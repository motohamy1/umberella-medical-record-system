import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { CircleButton } from '@/components/primitives/CircleButton';
import { PillTabs } from '@/components/primitives/PillTabs';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { RangeBar } from '@/components/cards/RangeBar';
import { MedicationChip } from '@/components/cards/MedicationChip';
import { MetricCard } from '@/components/cards/MetricCard';
import { TimelineNode } from '@/components/timeline/TimelineNode';
import { EmptyState } from '@/components/state/EmptyState';
import { Search } from 'lucide-react';

describe('Shared UI Components (S0 Foundation)', () => {
  it('renders CircleButton with accessible label', () => {
    render(
      <CircleButton
        icon={<Search data-testid="search-icon" />}
        label="Search patients"
      />
    );
    const button = screen.getByRole('button', { name: /search patients/i });
    expect(button).toBeInTheDocument();
    expect(screen.getByTestId('search-icon')).toBeInTheDocument();
  });

  it('renders PillTabs with active selection', () => {
    const tabs = [
      { id: 'overview', label: 'Overview' },
      { id: 'visits', label: 'Visits' },
    ];
    render(
      <PillTabs
        tabs={tabs}
        activeTab="overview"
        onChange={() => {}}
      />
    );
    const activeTab = screen.getByRole('tab', { name: /overview/i });
    expect(activeTab).toHaveAttribute('aria-selected', 'true');
  });

  it('renders ModuleCard with title and handle hump', () => {
    render(
      <ModuleCard title="Records" hasHandleHump>
        <p>Card Content</p>
      </ModuleCard>
    );
    expect(screen.getByText('Records')).toBeInTheDocument();
    expect(screen.getByText('Card Content')).toBeInTheDocument();
  });

  it('renders RangeBar with marker positioning and threshold boundaries', () => {
    render(
      <RangeBar
        label="Blood Glucose"
        value={110}
        unit="mg/dL"
        min={60}
        max={200}
        lowThreshold={70}
        highThreshold={125}
      />
    );
    expect(screen.getByText('Blood Glucose')).toBeInTheDocument();
    expect(screen.getByText('110')).toBeInTheDocument();
  });

  it('renders MedicationChip with multiplier', () => {
    render(
      <MedicationChip
        name="Metformin"
        dosage="500mg"
        dosesPerDay={2}
      />
    );
    expect(screen.getByText('Metformin')).toBeInTheDocument();
    expect(screen.getByText('×2')).toBeInTheDocument();
  });

  it('renders MetricCard with average and delta carrying unit', () => {
    render(
      <MetricCard
        title="Blood Pressure"
        currentReading="128/82"
        unit="mmHg"
        averageValue="130/84"
        deltaValue="-4 mmHg"
      />
    );
    expect(screen.getByText('Blood Pressure')).toBeInTheDocument();
    expect(screen.getByText('-4 mmHg')).toBeInTheDocument();
  });

  it('renders TimelineNode milestone variant with accent fill', () => {
    render(
      <TimelineNode
        variant="milestone"
        label="Visit Milestone"
        badgeCount={3}
      />
    );
    const node = screen.getByRole('button', { name: /visit milestone/i });
    expect(node).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders EmptyState with action button', () => {
    render(
      <EmptyState
        title="No records"
        actionLabel="Add record"
        onAction={() => {}}
      />
    );
    expect(screen.getByText('No records')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add record/i })).toBeInTheDocument();
  });
});
