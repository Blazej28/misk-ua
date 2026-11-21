import { createHash } from 'crypto'
import type { ParsedTx } from './parse'

/**
 * Blokada duplikatów operacji z wyciągów — niezależna od formatu pliku (MT940, camt, CSV, PDF).
 *
 * Klucz operacji: numer rachunku + data + kwota + waluta + numer kolejny w tej grupie.
 * Tytuł i numer referencyjny NIE wchodzą do klucza, bo różne formaty (i odczyt PDF przez AI)
 * zapisują je inaczej. Numer kolejny sprawia, że dwie identyczne operacje tego samego dnia
 * są zapisane obie, a ponowne wgranie tego samego okresu (w dowolnym formacie) dodaje tylko
 * operacje, których jeszcze nie ma. Unikalny indeks (company_id, dedupe_key) pilnuje tego w bazie.
 * Ta sama formuła jest w scripts/022-duplikaty-wyciagow.sql (przeliczenie istniejących operacji).
 */

/** Ostatnie 26 cyfr numeru rachunku (z wyciągu albo z wybranego rachunku firmy), a gdy brak — „-”. */
export function accountKey(...candidates: (string | null | undefined)[]): string {
  for (const c of candidates) {
    const d = (c ?? '').replace(/\D/g, '').slice(-26)
    if (d.length >= 10) return d
  }
  return '-'
}

export function groupKey(acc: string, t: Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'>) {
  return `v2|${acc}|${t.booking_date}|${t.amount.toFixed(2)}|${t.currency.toUpperCase()}`
}

/** Klucze dla operacji w kolejności z pliku: grupa + „#n” (n = który raz ta grupa występuje w pliku). */
export function assignKeys(acc: string, txs: Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'>[]): string[] {
  const seen = new Map<string, number>()
  return txs.map(t => {
    const g = groupKey(acc, t)
    const n = (seen.get(g) ?? 0) + 1
    seen.set(g, n)
    return `${g}#${n}`
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Które z podanych kluczy są już w bazie tej firmy. */
export async function existingKeys(supabase: Db, companyId: string, keys: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  const uniq = [...new Set(keys)]
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase
      .from('bank_transactions')
      .select('dedupe_key')
      .eq('company_id', companyId)
      .in('dedupe_key', uniq.slice(i, i + 200))
    if (error) throw new Error(error.message)
    for (const r of data ?? []) out.add(r.dedupe_key)
  }
  return out
}

export const fileHash = (buf: Uint8Array) => createHash('sha256').update(buf).digest('hex')

/** Czy ten sam plik (identyczne bajty) był już wgrany w tej firmie — zwraca datę wgrania albo null. */
export async function previousUpload(supabase: Db, companyId: string, hash: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('bank_imports')
    .select('created_at')
    .eq('company_id', companyId)
    .eq('file_hash', hash)
    .order('created_at', { ascending: true })
    .limit(1)
  if (error || !data?.length) return null // brak kolumny przed migracją 022 → po prostu bez tej informacji
  return String(data[0].created_at).slice(0, 10)
}
