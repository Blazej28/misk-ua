import { generateText, Output } from 'ai'
import { z } from 'zod'
import type { ParsedStatement, ParsedTx } from './parse'

/**
 * Wyciąg w PDF: plik idzie do modelu AI (przez Vercel AI Gateway), który zwraca listę operacji.
 * Wynik NIE jest zapisywany od razu — użytkownik ogląda podgląd i dopiero go zatwierdza.
 */

export const PDF_MAX_BYTES = 4 * 1024 * 1024 // limit treści żądania na Vercel to ~4,5 MB
export const PDF_MAX_PAGES = 40
export const PDF_MAX_TX = 1000

const MODEL = process.env.BANK_PDF_MODEL || 'anthropic/claude-sonnet-5.5'

/** Szybka walidacja pliku przed wysłaniem do AI. Zwraca komunikat błędu albo null. */
export function checkPdf(buf: Uint8Array): string | null {
  const head = new TextDecoder('latin1').decode(buf.subarray(0, 1024))
  if (!head.includes('%PDF-')) return 'To nie jest plik PDF'
  if (buf.length > PDF_MAX_BYTES) return 'PDF jest za duży (maks. 4 MB). Podziel wyciąg na krótsze okresy.'
  const body = new TextDecoder('latin1').decode(buf)
  if (/\/Encrypt\b/.test(body)) return 'PDF jest zabezpieczony hasłem. Pobierz z banku wersję bez hasła albo wyciąg w MT940/CSV.'
  const pages = (body.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length
  if (pages > PDF_MAX_PAGES) return `PDF ma ${pages} stron (maks. ${PDF_MAX_PAGES}). Podziel wyciąg na krótsze okresy.`
  return null
}

const txSchema = z.object({
  booking_date: z.string().describe('Data księgowania w formacie RRRR-MM-DD'),
  amount: z.number().describe('Kwota: dodatnia dla wpływu/uznania, ujemna dla wydatku/obciążenia'),
  currency: z.string().describe('Kod waluty ISO, np. PLN'),
  counterparty_name: z.string().nullable(),
  counterparty_account: z.string().nullable().describe('Numer rachunku kontrahenta, same cyfry/litery IBAN'),
  title: z.string().nullable().describe('Tytuł / opis operacji'),
  bank_ref: z.string().nullable().describe('Numer referencyjny operacji, jeśli jest'),
})

const statementSchema = z.object({
  is_bank_statement: z.boolean().describe('Czy dokument to wyciąg lub historia rachunku bankowego'),
  account_number: z.string().nullable().describe('Numer rachunku, którego dotyczy wyciąg'),
  currency: z.string().nullable(),
  opening_balance: z.number().nullable().describe('Saldo początkowe, jeśli podane'),
  closing_balance: z.number().nullable().describe('Saldo końcowe, jeśli podane'),
  transactions: z.array(txSchema),
})

const PROMPT = `Jesteś asystentem księgowym. Załączony PDF powinien być wyciągiem bankowym lub historią rachunku z polskiego banku.
Wypisz WSZYSTKIE operacje ze wszystkich stron, w kolejności z dokumentu, niczego nie pomijaj i niczego nie wymyślaj.
- amount: wpływ (uznanie, "Ma") dodatni, wydatek (obciążenie, "Winien") ujemny; kropka dziesiętna, bez separatorów tysięcy.
- booking_date: data księgowania (gdy brak, data operacji) jako RRRR-MM-DD.
- counterparty_name: nadawca wpływu albo odbiorca wydatku; counterparty_account: jego numer rachunku, jeśli widoczny.
- title: tytuł przelewu / opis operacji (z numerami faktur, jeśli są).
- Pomiń wiersze sald, sum i podsumowań — to nie są operacje.
Jeśli to nie jest wyciąg bankowy, ustaw is_bank_statement=false i zwróć pustą listę.`

const clean = (s: string | null | undefined, max: number) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}

/** Porządkuje i sprawdza operacje (zarówno z AI, jak i odesłane z podglądu przez przeglądarkę). */
export function sanitizeTx(list: unknown[]): { transactions: ParsedTx[]; skipped: number } {
  const out: ParsedTx[] = []
  let skipped = 0
  for (const raw of list.slice(0, PDF_MAX_TX)) {
    const r = txSchema.safeParse(raw)
    if (!r.success) {
      skipped++
      continue
    }
    const t = r.data
    const d = t.booking_date.trim().slice(0, 10)
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && d >= '2000-01-01' && d <= '2100-01-01'
    const amount = Math.round(t.amount * 100) / 100
    if (!valid || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) >= 1e10) {
      skipped++
      continue
    }
    const cur = t.currency.trim().toUpperCase()
    out.push({
      booking_date: d,
      amount,
      currency: /^[A-Z]{3}$/.test(cur) ? cur : 'PLN',
      counterparty_name: clean(t.counterparty_name, 300),
      counterparty_account: clean(t.counterparty_account?.replace(/[\s-]/g, '').toUpperCase(), 40),
      title: clean(t.title, 1000),
      bank_ref: clean(t.bank_ref, 100),
    })
  }
  return { transactions: out, skipped: skipped + Math.max(0, list.length - PDF_MAX_TX) }
}

export interface PdfPreview extends Omit<ParsedStatement, 'format'> {
  format: 'pdf'
  opening_balance: number | null
  closing_balance: number | null
}

export async function parsePdfStatement(buf: Uint8Array): Promise<PdfPreview> {
  const { output } = await generateText({
    model: MODEL,
    output: Output.object({ schema: statementSchema }),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'file', data: buf, mediaType: 'application/pdf' },
          { type: 'text', text: PROMPT },
        ],
      },
    ],
  })
  const warnings: string[] = []
  if (!output.is_bank_statement) {
    return { format: 'pdf', account: null, transactions: [], opening_balance: null, closing_balance: null, warnings: ['Ten PDF nie wygląda na wyciąg bankowy'] }
  }
  const { transactions, skipped } = sanitizeTx(output.transactions)
  if (skipped) warnings.push(`Pominięto ${skipped} wierszy bez poprawnej daty lub kwoty`)
  // Kontrola: saldo początkowe + suma operacji = saldo końcowe
  const ob = output.opening_balance
  const cb = output.closing_balance
  if (ob !== null && cb !== null && transactions.length) {
    const sum = transactions.reduce((s, t) => s + t.amount, 0)
    const diff = Math.round((ob + sum - cb) * 100) / 100
    if (Math.abs(diff) > 0.01) warnings.push(`Suma operacji nie zgadza się z saldami wyciągu (różnica ${diff.toFixed(2)}). Sprawdź podgląd, czy niczego nie brakuje.`)
  }
  const acc = output.account_number?.replace(/[\s-]/g, '').toUpperCase() || null
  return { format: 'pdf', account: acc, transactions, opening_balance: ob, closing_balance: cb, warnings }
}
