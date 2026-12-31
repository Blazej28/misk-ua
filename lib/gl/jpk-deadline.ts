/**
 * Termin przekazania JPK_KR_PD i JPK_ST_KR: do końca 7. miesiąca po zakończeniu roku podatkowego
 * (art. 9 ust. 1c ustawy o CIT, od 1.07.2026). Obowiązek: podatnicy składający JPK_V7M za lata od 2026,
 * pozostali za lata od 2027 (JPK_ST_KR za 2025 nie jest wymagany, a za lata 2026–2028 – zwolnienie, patrz stKrExempt).
 */
/** Podstawa zwolnienia z JPK_ST_KR za lata 2026–2028 (źródło: api.sejm.gov.pl/eli/acts/DU/2026/1444). */
export const ST_KR_EXEMPTION =
  'Za lata podatkowe rozpoczęte w 2026–2028 r. JPK_ST_KR nie trzeba składać (rozporządzenie MFiG z 29.10.2026, Dz.U. 2026 poz. 1444) – nie dotyczy podatników wymienionych w art. 9 ust. 1d ustawy o CIT. Plik nadal można pobrać z programu.'

/**
 * Zwolnienie z prowadzenia ewidencji środków trwałych w programie i jej przesyłania (JPK_ST_KR) za lata podatkowe
 * rozpoczęte po 31.12.2025 i przed 1.01.2029 (§ 1 rozporządzenia, Dz.U. 2026 poz. 1444); wyjątek: podatnicy
 * z art. 9 ust. 1d ustawy o CIT (program ich nie rozpoznaje – stąd informacja, nie blokada).
 */
export function stKrExempt(year: number, fiscalTo?: string | null): boolean {
  const end = fiscalTo && /^\d{4}-\d{2}-\d{2}$/.test(fiscalTo) ? fiscalTo : `${year}-12-31`
  const [y, m] = end.split('-').map(Number)
  const startYear = m === 12 ? y : y - 1
  return startYear >= 2026 && startYear <= 2028
}

export function jpkDeadline(year: number, fiscalTo?: string | null, today = new Date()) {
  const end = fiscalTo && /^\d{4}-\d{2}-\d{2}$/.test(fiscalTo) ? fiscalTo : `${year}-12-31`
  const [y, m] = end.split('-').map(Number)
  // ostatni dzień 7. miesiąca po miesiącu, w którym kończy się rok
  const due = new Date(Date.UTC(y, m + 7, 0)).toISOString().slice(0, 10)
  const days = Math.ceil(
    (Date.parse(due) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86_400_000,
  )
  return {
    due,
    days,
    stKrExempt: stKrExempt(year, fiscalTo),
    note:
      year < 2026
        ? 'Za lata przed 2026 r. pliki składa się tylko w wyjątkowych przypadkach (duzi podatnicy, PGK); JPK_ST_KR za 2025 nie jest wymagany.'
        : year === 2026
          ? 'Za 2026 r. obowiązek mają podatnicy składający JPK_V7M; pozostali (JPK_V7K, zwolnieni z VAT) od roku 2027.'
          : null,
  }
}
