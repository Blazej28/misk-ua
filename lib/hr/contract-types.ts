/**
 * Rodzaje umów w Kadrach (te same wartości w employees, employment_contracts i attendance_workers).
 *  - employment_contract: umowa o pracę – lista obecności tak, rachunek nie (wynagrodzenie z listy płac),
 *  - civil_law: umowa zlecenie – lista obecności i rachunek,
 *  - task_order: umowa o dzieło – rachunek do umowy o dzieło (kwota, bez godzin), bez listy obecności,
 *  - b2b: podwykonawca – rozlicza się fakturą, bez listy i rachunku.
 */
export const CONTRACT_TYPES = ['employment_contract', 'civil_law', 'task_order', 'b2b'] as const
export type ContractType = (typeof CONTRACT_TYPES)[number]

export const CONTRACT_LABELS: Record<string, string> = {
  employment_contract: 'Umowa o pracę',
  civil_law: 'Umowa zlecenie',
  task_order: 'Umowa o dzieło',
  b2b: 'Podwykonawca (B2B)',
  other: 'Inna',
}

export const contractLabel = (t: string | null | undefined) => CONTRACT_LABELS[t ?? 'civil_law'] ?? 'Inna'

/** Czy osoba tego rodzaju ma co miesiąc listę obecności. */
export const hasAttendanceList = (t: string | null | undefined) =>
  (t ?? 'civil_law') === 'civil_law' || t === 'employment_contract'
/** Czy osoba tego rodzaju dostaje rachunek z aplikacji. */
export const hasBill = (t: string | null | undefined) => (t ?? 'civil_law') === 'civil_law' || t === 'task_order'
/** Czy osoba w ogóle trafia na miesięczne zestawienie (B2B nie – wystawia fakturę). */
export const inMonthlySheet = (t: string | null | undefined) => hasAttendanceList(t) || hasBill(t)
