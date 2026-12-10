/**
 * Dokument dla innej firmy tej samej osoby: MiSKA (WhatsApp, czat w aplikacji, e-mail) zapisuje dokument w aktywnej
 * firmie, ale na dokumencie jest NIP innej firmy, do której osoba ma dostęp (np. paragon na „Dopieszczanie Wnętrz”
 * wysłany, gdy aktywna była „Fachowcy”). Wtedy pytamy: „Ten dokument jest dla firmy X (NIP …) – zapisać tam?”.
 * Czyste funkcje (bez bazy) – testy w tests/document-company-nip.test.ts.
 */

export type OwnCompany = { id: string; name: string; nip: string | null; /** IČO / drugi identyfikator firmy */ regon?: string | null }
export type PartyNips = { buyer?: string | null; seller?: string | null; other?: string | null }
export type CompanyMatch = OwnCompany & { nip: string; party: 'buyer' | 'seller' | 'other' }

/** Identyfikator firmy porównywany po samych cyfrach (SK: DIČ 10, IČO 8, IČ DPH „SK…” → DIČ; UA: ЄДРПОУ 8, РНОКПП 10). */
export const idDigits = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')
const valid = (s: string) => s.length >= 8 && s.length <= 10
const idsOf = (c: { nip: string | null; regon?: string | null }) => [c.nip, c.regon].map(idDigits).filter(valid)

/**
 * Firma osoby (inna niż aktywna), której NIP jest na dokumencie – tylko gdy NIP aktywnej firmy na nim NIE występuje.
 * Kolejność: nabywca (koszt), sprzedawca (sprzedaż), inna strona. Brak dopasowania → null.
 */
export function otherOwnCompanyForDocument(nips: PartyNips | null | undefined, current: { id: string; nip: string | null; regon?: string | null }, companies: OwnCompany[]): CompanyMatch | null {
  if (!nips) return null
  const parties = (['buyer', 'seller', 'other'] as const).map(p => ({ party: p, nip: idDigits(nips[p]) })).filter(x => valid(x.nip))
  if (!parties.length) return null
  const own = idsOf(current)
  if (parties.some(x => own.includes(x.nip))) return null
  for (const { party, nip } of parties) {
    const c = companies.find(k => k.id !== current.id && idsOf(k).includes(nip))
    if (c) return { ...c, nip, party }
  }
  return null
}

/** NIP nabywcy z notatki weryfikacji („Na dokumencie jest NIP nabywcy 7712600740, inny niż NIP firmy”). */
export function buyerNipFromNote(note: string | null | undefined): string | null {
  const m = /NIP nabywcy (\d{8,10})/.exec(String(note ?? ''))
  return m ? m[1] : null
}

/** Odpowiedź na pytanie o firmę: TAK = przenieś, NIE = zostaw w aktywnej firmie. */
export function parseCompanyMoveReply(normalized: string): 'yes' | 'no' | null {
  const t = normalized.replace(/[.!,]+$/g, '').trim()
  if (/^(tak|ok|okej|так|так перенеси|перенеси|перенось|збережи там|зберегти там|добре|да|zapisz tam|przenies|przenies tam|tak przenies|tak zapisz|zgadza sie|dobrze)$/.test(t)) return 'yes'
  if (/^(nie|zostaw|nie przenos|zostaw tutaj|ні|нi|нет|залиш|залиш тут|не перенось)$/.test(t)) return 'no'
  return null
}
