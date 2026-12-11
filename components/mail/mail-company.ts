'use client'

import { useAppOptional } from '@/lib/context'
import { useOfficeCompany } from '@/lib/office/use-office-company'

/**
 * Firma, w której działa Poczta.
 * - U klienta: wybrana firma (jak dotąd).
 * - W Panelu księgowej: skrzynki należą do firmy biura (ta sama „firma biura” co w Fakturowaniu biura),
 *   więc nie zmieniają się przy przełączaniu klientów; udostępnianie skrzynki = osoby z biura, stopka i
 *   „Adres MiSK firmy” = firmy biura. Załączniki zapisują się w firmie klienta wybranej u góry ekranu
 *   (bez wybranego klienta – w firmie biura).
 * - Wybrana u góry własna firma (Właściciel/Administrator) – zawsze ta firma, także w Panelu księgowej.
 * - Bez firmy biura (np. pracownik biura, który nie jest Właścicielem) – wybrana firma, jak u klienta.
 */
export function useMailCompany(scope: 'company' | 'private' = 'company') {
  const app = useAppOptional()
  const accountant = scope === 'company' && app?.viewMode === 'accountant'
  const officeState = useOfficeCompany(accountant)
  const active = app?.activeCompany ?? null
  // Własna firma osoby (jest w niej Właścicielem albo Administratorem, np. wybrana u góry) działa jak u klienta:
  // jej skrzynki, jej stopka, jej ukrywanie. Firma biura zastępuje tylko firmę klienta biura.
  const ownActive = !!active && !!officeState.list?.some(c => c.id === active.id)
  const office = accountant && !ownActive ? officeState.office : null
  const mailbox = office ?? active
  const doc = active ?? office
  return {
    /** Panel księgowej: czekamy na listę firm biura, żeby nie wczytywać skrzynek 2× (najpierw dla klienta). */
    ready: !accountant || !officeState.loading,
    accountant,
    officeState,
    /** Firma skrzynek: lista, ukrywanie, udostępnianie, stopka, adres MiSK. */
    companyId: mailbox?.id ?? null,
    companyName: mailbox?.name ?? null,
    /** Firma, do której zapisują się załączniki (Moje dokumenty, protokoły, faktury). */
    docCompanyId: doc?.id ?? null,
    docCompanyName: doc?.name ?? null,
    /** Skrzynki biura, a dokumenty klienta (pokazujemy pasek z informacją). */
    split: !!office && !!active && office.id !== active.id,
    /** Pytanie „Która firma to Twoje biuro?” – tylko gdy u góry jest firma klienta. */
    askOffice: accountant && !ownActive && officeState.needsChoice,
  }
}
