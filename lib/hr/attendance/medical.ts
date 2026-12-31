import { APP_TIME_ZONE } from '@/lib/country'
import { REMINDER_TIERS, dueTier, type ReminderTier } from '@/lib/hr/documents/tiers'

/**
 * Badania lekarskie (medycyna pracy). Obowiązkowe przy umowie o pracę – tam brak badań też jest ostrzeżeniem.
 * Przy innych umowach pilnujemy ważności tylko wtedy, gdy ją wpisano.
 * Przypomnienia: 30, 14 i 7 dni przed końcem ważności.
 */
export const MEDICAL_REMINDER_DAYS = REMINDER_TIERS

export interface WithMedical {
  id: string
  active: boolean
  contract_type?: string | null
  medical_exam_date?: string | null
  medical_exam_valid_until?: string | null
}

export type MedicalStatus = 'missing' | 'expired' | 'expiring' | 'ok' | 'none'

export const todayPl = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

const days = (date: string, today: string) =>
  Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)

export const medicalRequired = (w: Pick<WithMedical, 'contract_type'>) => w.contract_type === 'employment_contract'

export function medicalStatus(w: WithMedical, today = todayPl()): { status: MedicalStatus; days: number | null } {
  const until = w.medical_exam_valid_until
  if (!until) return { status: medicalRequired(w) ? 'missing' : 'none', days: null }
  const d = days(until, today)
  if (d < 0) return { status: 'expired', days: d }
  if (d <= MEDICAL_REMINDER_DAYS.month) return { status: 'expiring', days: d }
  return { status: 'ok', days: d }
}

/** Aktywne osoby z problemem z badaniami: brak (umowa o pracę), wygasłe albo kończące się w ciągu 30 dni. */
export function medicalAlerts<T extends WithMedical>(workers: T[], today = todayPl()) {
  return workers
    .filter(w => w.active)
    .map(w => ({ worker: w, ...medicalStatus(w, today) }))
    .filter(x => x.status === 'missing' || x.status === 'expired' || x.status === 'expiring')
    .sort((a, b) => (a.days ?? -9999) - (b.days ?? -9999))
}

export const plDate = (d: string) => d.split('-').reverse().join('.')

/** Krótki opis stanu badań do listy i ostrzeżeń. */
export function medicalText(s: { status: MedicalStatus; days: number | null }, until?: string | null) {
  if (s.status === 'missing') return 'brak badań lekarskich'
  if (s.status === 'none' || !until) return ''
  if (s.status === 'expired') return `badania wygasły ${plDate(until)}`
  if (s.status === 'expiring')
    return `badania ważne do ${plDate(until)} (${s.days === 0 ? 'dziś' : s.days === 1 ? 'jutro' : `za ${s.days} dni`})`
  return `badania do ${plDate(until)}`
}

export function dueMedicalReminder(
  w: {
    medical_exam_valid_until: string | null
    medical_reminder_month_sent_at?: string | null
    medical_reminder_2w_sent_at?: string | null
    medical_reminder_week_sent_at?: string | null
  },
  today: string,
): ReminderTier | null {
  if (!w.medical_exam_valid_until) return null
  return dueTier(days(w.medical_exam_valid_until, today), {
    month: w.medical_reminder_month_sent_at,
    two_weeks: w.medical_reminder_2w_sent_at,
    week: w.medical_reminder_week_sent_at,
  })
}

export function medicalReminderMessage(
  w: { first_name: string; last_name: string; medical_exam_valid_until: string },
  today: string,
) {
  const d = days(w.medical_exam_valid_until, today)
  const when = d === 0 ? 'dziś' : d === 1 ? 'jutro' : `za ${d} dni`
  const who = `${w.first_name} ${w.last_name}`
  return {
    title: `Badania lekarskie kończą się ${when}: ${who}`,
    body: `Orzeczenie lekarskie ${who} jest ważne do ${plDate(w.medical_exam_valid_until)} (${when}). Wystaw skierowanie na badania okresowe i wpisz nową datę ważności w kartotece.`,
  }
}
