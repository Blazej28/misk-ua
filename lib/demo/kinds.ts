import type { ModuleKey } from '@/lib/modules'

/**
 * Dema dla nowych osób („Wypróbuj demo”). Moduł bez zależności serwerowych,
 * używany przez stronę /demo, baner demo i serwer.
 */
export type DemoKind = 'budowlana' | 'auto' | 'kwiaciarnia'

export const DEMO_KINDS: DemoKind[] = ['budowlana', 'auto', 'kwiaciarnia']

export interface DemoKindInfo {
  kind: DemoKind
  title: string
  companyName: string
  short: string
  shows: string[]
  /** Moduły wyłączone w tym demo (menu dopasowane do branży) */
  disabledModules: ModuleKey[]
}

export const DEMO_INFO: Record<DemoKind, DemoKindInfo> = {
  budowlana: {
    kind: 'budowlana',
    title: 'Firma budowlana',
    companyName: 'Budmar Demo sp. z o.o.',
    short: 'Remonty i wykończenia: projekty, podwykonawcy, magazyn materiałów, ekipy.',
    shows: [
      'Faktury sprzedaży i zakupu z ostatnich miesięcy',
      'Projekty z budżetem i kaucjami',
      'Wyciąg bankowy z dopasowanymi płatnościami',
      'Magazyn materiałów i cennik usług',
      'Oferty dla klientów',
      'Pracownicy, umowy i lista płac',
      'Polisy OC firmy, sprzętu i aut z przypomnieniami',
    ],
    disabledModules: ['whatsapp'],
  },
  auto: {
    kind: 'auto',
    title: 'Myjnia i oklejanie aut',
    companyName: 'AutoBlask Demo sp. z o.o.',
    short: 'Mycie, detailing, folie PPF i zmiana koloru. Oferta z autem klienta i protokół ze zdjęciami.',
    shows: [
      'Oferta z numerem rejestracyjnym i VIN auta',
      'Protokół odbioru auta ze zdjęciami przed i po',
      'Cennik usług: mycie, detailing, oklejanie',
      'Sprzedaż z kasy fiskalnej za mycie (raporty miesięczne i dobowe)',
      'Magazyn folii i chemii',
      'Faktury, wyciąg bankowy, podatki',
      'Polisa OC firmy i auto firmowe z polisą',
    ],
    disabledModules: ['projects', 'reports', 'recurring', 'whatsapp'],
  },
  kwiaciarnia: {
    kind: 'kwiaciarnia',
    title: 'Kwiaciarnia',
    companyName: 'Kwiaciarnia Demo Anna Zielińska',
    short: 'Bukiety, dekoracje ślubne i firmowe, abonamenty na kwiaty do biur, dostawy.',
    shows: [
      'Sprzedaż z kasy fiskalnej (raporty miesięczne i dobowe) i faktury dla firm',
      'Oferta na dekorację ślubu lub eventu',
      'Faktury cykliczne za abonament kwiatowy dla biur',
      'Magazyn kwiatów ciętych, doniczek i akcesoriów',
      'Zakupy od hurtowni i wyciąg bankowy',
      'Florystki i dostawca na umowach',
      'Polisy OC i lokalu, auto dostawcze z polisą',
    ],
    disabledModules: ['projects', 'reports', 'whatsapp'],
  },
}

export function isDemoKind(v: unknown): v is DemoKind {
  return v === 'budowlana' || v === 'auto' || v === 'kwiaciarnia'
}

/** Po tylu dniach bez wejścia firma demo jest usuwana (dane leada zostają). */
export const DEMO_TTL_DAYS = 14

/** Komunikat, gdy w demo ktoś próbuje coś wysłać na zewnątrz. */
export const DEMO_BLOCKED_MESSAGE =
  'To jest wersja demo: nic nie zostało wysłane naprawdę (e-mail, SMS, WhatsApp i KSeF są w demo wyłączone).'
