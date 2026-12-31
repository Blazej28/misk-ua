import type { AgencyRole } from '@/lib/team'

/** Części agencji: zakładki na ekranie i pozycje działu „Agencja pracy” w menu (adres: /agencja-pracy?tab=…). */
export const AGENCY_TABS = [
  ['projekty', 'Projekty'],
  ['tablica', 'Gdzie kto pracuje'],
  ['godziny', 'Godziny i rozliczenia'],
  ['kandydaci', 'Kandydaci'],
  ['zamowienia', 'Zamówienia'],
  ['pracownicy', 'Pracownicy'],
  ['dokumenty', 'Dokumenty'],
  ['zespol', 'Zespół'],
  ['obowiazki', 'Obowiązki agencji'],
  ['strona', 'Strona internetowa'],
  ['start', 'Jak zacząć'],
] as const
export type AgencyTab = (typeof AGENCY_TABS)[number][0]
export const agencyHref = (tab: AgencyTab) => `/agencja-pracy?tab=${tab}`

/** Zakładki węższych ról; pozostałe osoby widzą wszystkie. */
export const ROLE_TABS: Record<AgencyRole, AgencyTab[]> = { foreman: ['godziny'], recruiter: ['kandydaci'] }
