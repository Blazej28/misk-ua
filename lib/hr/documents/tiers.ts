/**
 * Progi przypomnień o końcu ważności dokumentów pracownika (badania, BHP, uprawnienia, pobyt):
 * 30, 14 i 7 dni przed. Każdy próg wysyłamy raz; gdy cron „przeskoczy” próg (np. dokument dodany 10 dni
 * przed końcem), wysyłamy tylko najbliższy i oznaczamy wcześniejsze jako wysłane.
 */
export const REMINDER_TIERS = { month: 30, two_weeks: 14, week: 7 } as const
export type ReminderTier = keyof typeof REMINDER_TIERS

export interface TierStamps {
  month?: string | null
  two_weeks?: string | null
  week?: string | null
}

/** Który próg wysłać dziś przy `daysLeft` dniach do końca ważności (null = nic). */
export function dueTier(daysLeft: number, sent: TierStamps): ReminderTier | null {
  if (daysLeft < 0) return null
  if (daysLeft <= REMINDER_TIERS.week) return sent.week ? null : 'week'
  if (daysLeft <= REMINDER_TIERS.two_weeks) return sent.two_weeks ? null : 'two_weeks'
  if (daysLeft <= REMINDER_TIERS.month) return sent.month ? null : 'month'
  return null
}

/**
 * Znaczniki do zapisu po wysłaniu progu `tier`. `cols` to nazwy kolumn w tabeli
 * (np. medical_reminder_month_sent_at, medical_reminder_2w_sent_at, medical_reminder_week_sent_at).
 */
export function tierStamp(
  tier: ReminderTier,
  sent: TierStamps,
  cols: { month: string; two_weeks: string; week: string },
  now = new Date().toISOString(),
) {
  const out: Record<string, string> = { [cols[tier]]: now }
  if (tier !== 'month' && !sent.month) out[cols.month] = now
  if (tier === 'week' && !sent.two_weeks) out[cols.two_weeks] = now
  return out
}

/** Zerowanie znaczników po zmianie daty ważności (przypomnienia liczą się od nowa). */
export const clearTiers = (cols: { month: string; two_weeks: string; week: string }) => ({
  [cols.month]: null,
  [cols.two_weeks]: null,
  [cols.week]: null,
})

export const MEDICAL_COLS = {
  month: 'medical_reminder_month_sent_at',
  two_weeks: 'medical_reminder_2w_sent_at',
  week: 'medical_reminder_week_sent_at',
}
export const LEGAL_COLS = {
  month: 'legal_reminder_month_sent_at',
  two_weeks: 'legal_reminder_2w_sent_at',
  week: 'legal_reminder_week_sent_at',
}
export const EXPIRY_COLS = {
  month: 'expiry_reminder_month_sent_at',
  two_weeks: 'expiry_reminder_2w_sent_at',
  week: 'expiry_reminder_week_sent_at',
}
