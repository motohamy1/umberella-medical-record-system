export interface DurationSample {
  visitTypeId: string;
  nameAr: string;
  nameEn: string;
  configuredMin: number;
  actualMinutes: number[];
}

export interface DurationSuggestion {
  visitTypeId: string;
  nameAr: string;
  nameEn: string;
  configuredMin: number;
  actualAvgMin: number;
  suggestedMin: number;
  sampleCount: number;
}

export interface RepeatNoShowContact {
  contactId: string;
  name: string;
  phone: string;
  noShowCount: number;
  totalCount: number;
  noShowRatePct: number;
}

export interface BusiestWeekdayStat {
  weekday: number;
  count: number;
}

/**
 * Scenario #8 rule: Only a COMPLETED visit for a contact without an existing patient file
 * is eligible for the "Create a patient file?" prompt. No-shows NEVER create files.
 */
export function isEligibleForPatientFilePrompt(params: {
  status: string;
  contactId: string | null;
  patientId: string | null;
  dismissedAt: string | null;
}): boolean {
  return (
    params.status === 'completed' &&
    Boolean(params.contactId) &&
    !params.patientId &&
    !params.dismissedAt
  );
}

/**
 * Generates duration adjustment suggestions when actual visit durations consistently differ
 * from the configured duration. Suggestions are NEVER applied without explicit user consent.
 */
export function computeDurationSuggestions(
  samples: DurationSample[],
  minSamples = 3,
  minDeltaMin = 3
): DurationSuggestion[] {
  const suggestions: DurationSuggestion[] = [];

  for (const s of samples) {
    const valid = s.actualMinutes.filter((m) => m > 0 && m <= 240);
    if (valid.length < minSamples) continue;

    const avg = valid.reduce((sum, v) => sum + v, 0) / valid.length;
    const roundedAvg = Math.round(avg);
    const suggested = Math.max(5, Math.min(240, Math.round(avg / 5) * 5));

    if (Math.abs(roundedAvg - s.configuredMin) >= minDeltaMin && suggested !== s.configuredMin) {
      suggestions.push({
        visitTypeId: s.visitTypeId,
        nameAr: s.nameAr,
        nameEn: s.nameEn,
        configuredMin: s.configuredMin,
        actualAvgMin: roundedAvg,
        suggestedMin: suggested,
        sampleCount: valid.length,
      });
    }
  }

  return suggestions;
}

export function flagRepeatNoShows(
  contacts: Array<{ contactId: string; name: string; phone: string; noShowCount: number; totalCount: number }>,
  minNoShows = 2
): RepeatNoShowContact[] {
  return contacts
    .filter((c) => c.noShowCount >= minNoShows && c.totalCount > 0)
    .map((c) => ({
      ...c,
      noShowRatePct: Math.round((c.noShowCount / c.totalCount) * 100),
    }))
    .sort((a, b) => b.noShowCount - a.noShowCount || b.noShowRatePct - a.noShowRatePct);
}

export function rankBusiestWeekdays(countsByWeekday: Map<number, number>): BusiestWeekdayStat[] {
  return Array.from(countsByWeekday.entries())
    .map(([weekday, count]) => ({ weekday, count }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
}
