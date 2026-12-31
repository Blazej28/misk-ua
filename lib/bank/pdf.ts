import { generateTextTracked } from '@/lib/ai/tracked'
import { maskPesel } from '@/lib/security/pii'
import { z } from 'zod'
import type { ParsedStatement, ParsedTx } from './parse'
import { isEncryptedPdf, pageToLines, PdfPasswordError, readPdfText } from '@/lib/pdf/text'
import { isPkoHistory, parsePkoHistory } from './pko-history'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Wyciąg w PDF. Wynik NIE jest zapisywany od razu — użytkownik ogląda podgląd i dopiero go zatwierdza.
 *  - „Historia rachunku” z PKO BP (iPKO) — odczyt bez AI, z warstwy tekstowej (lib/bank/pko-history.ts),
 *  - PDF zabezpieczony tylko przed edycją — tekst odszyfrowany pustym hasłem idzie do AI jako tekst,
 *  - pozostałe — plik idzie do modelu AI (przez Vercel AI Gateway), który zwraca listę operacji.
 */

export const PDF_MAX_BYTES = 4 * 1024 * 1024 // limit treści żądania na Vercel to ~4,5 MB
export const PDF_MAX_PAGES = 40
export const PDF_MAX_TX = 1000
/**
 * Historia rachunku PKO (odczyt bez AI): cała historia z kilku lat ma tysiące operacji.
 * Wcześniej obowiązywał limit 1000 — PKO wypisuje operacje od najnowszych, więc starsze były po cichu ucinane.
 */
export const HISTORY_MAX_TX = 10000
export const HISTORY_MAX_PAGES = 1000

const MODEL = process.env.BANK_PDF_MODEL || AI_MODELS.fast

/** Błąd z komunikatem dla użytkownika (np. PDF z hasłem do otwarcia, za dużo stron). */
export class PdfUserError extends Error {}

/**
 * Szybka walidacja pliku przed wysłaniem do AI. Zwraca komunikat błędu albo null.
 * Z opcją forStatement zaszyfrowany PDF i liczba stron są sprawdzane później (parsePdfStatement).
 */
export function checkPdf(buf: Uint8Array, opts: { forStatement?: boolean } = {}): string | null {
  const head = new TextDecoder('latin1').decode(buf.subarray(0, 1024))
  if (!head.includes('%PDF-')) return 'To nie jest plik PDF'
  if (buf.length > PDF_MAX_BYTES) return 'PDF jest za duży (maks. 4 MB). Podziel wyciąg na krótsze okresy.'
  if (opts.forStatement) return null
  const body = new TextDecoder('latin1').decode(buf)
  // Wywołujący zdejmuje wcześniej samą blokadę edycji (openPdfWithoutPassword) – tu zostaje tylko PDF z hasłem do otwarcia
  if (/\/Encrypt\b/.test(body))
    return 'PDF потребує пароля для відкриття. Збережіть його без пароля (напр. «Друк → Зберегти як PDF») і завантажте знову.'
  return tooManyPages(countPages(buf))
}

/** Za dużo stron do odczytu przez AI — komunikat albo null. */
function tooManyPages(n: number): string | null {
  return n > PDF_MAX_PAGES ? `PDF ma ${n} stron (maks. ${PDF_MAX_PAGES}). Podziel wyciąg na krótsze okresy.` : null
}
const countPages = (buf: Uint8Array) =>
  (new TextDecoder('latin1').decode(buf).match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length

const txSchema = z.object({
  booking_date: z.string().describe('Data księgowania w formacie RRRR-MM-DD'),
  amount: z.number().describe('Kwota: dodatnia dla wpływu/uznania, ujemna dla wydatku/obciążenia'),
  currency: z.string().describe('Kod waluty ISO, np. PLN'),
  counterparty_name: z.string().nullable(),
  counterparty_account: z.string().nullable().describe('Numer rachunku kontrahenta, same cyfry/litery IBAN'),
  title: z.string().nullable().describe('Tytuł / opis operacji'),
  bank_ref: z.string().nullable().describe('Numer referencyjny operacji, jeśli jest'),
})

/** Liczba stron w jednym zapytaniu do AI. Fragmenty idą równolegle, więc długi wyciąg nie przekracza limitu czasu. */
const PAGES_PER_CHUNK = 3
const AI_TIMEOUT_MS = 240_000

const PROMPT = `Jesteś asystentem księgowym. Załączony PDF to fragment (kilka stron) wyciągu bankowego lub historii rachunku z polskiego banku.
Wypisz WSZYSTKIE operacje z tych stron, w kolejności z dokumentu, niczego nie pomijaj i niczego nie wymyślaj.
Odpowiedz wyłącznie liniami tekstu, bez komentarzy i bez bloków kodu. Pola oddzielaj znakiem |, a znak | wewnątrz tekstu zamień na /.
Każda operacja to jedna linia:
T|data RRRR-MM-DD|kwota|waluta|kontrahent|rachunek kontrahenta|tytuł|numer referencyjny
- data: data księgowania (gdy brak, data operacji). Rok przepisz dokładnie z dokumentu; gdy w wierszu jest tylko dzień i miesiąc, weź rok z okresu wyciągu. Uważaj, by nie zamienić dnia z miesiącem.
- kwota: wpływ (uznanie, "Ma") dodatnia, wydatek (obciążenie, "Winien") ujemna; kropka dziesiętna, bez separatorów tysięcy.
- kontrahent: nadawca wpływu albo odbiorca wydatku; puste pole, gdy brak. Tytuł z numerami faktur, jeśli są.
Dodatkowo, jeśli występują na tych stronach:
A|numer rachunku, którego dotyczy wyciąg
P|początek okresu wyciągu RRRR-MM-DD|koniec okresu RRRR-MM-DD
O|saldo początkowe
C|saldo końcowe
Pomiń wiersze sald, sum i podsumowań — to nie są operacje.
Jeśli dokument nie jest wyciągiem bankowym, odpowiedz jedną linią: X`

/** Dzieli PDF na fragmenty po kilka stron. Gdy pdf-lib nie poradzi sobie z plikiem, zwraca cały plik. */
async function splitPdf(buf: Uint8Array): Promise<Uint8Array[]> {
  try {
    const { PDFDocument } = await import('pdf-lib')
    const src = await PDFDocument.load(buf, { ignoreEncryption: false, updateMetadata: false })
    const n = src.getPageCount()
    if (n <= PAGES_PER_CHUNK) return [buf]
    const out: Uint8Array[] = []
    for (let i = 0; i < n; i += PAGES_PER_CHUNK) {
      const doc = await PDFDocument.create()
      const idx = Array.from({ length: Math.min(PAGES_PER_CHUNK, n - i) }, (_, k) => i + k)
      const pages = await doc.copyPages(src, idx)
      pages.forEach(p => doc.addPage(p))
      out.push(await doc.save())
    }
    return out
  } catch {
    return [buf]
  }
}

const num = (s: string | undefined) => {
  const v = Number((s ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.'))
  return s && Number.isFinite(v) ? v : null
}

interface ChunkResult {
  notStatement: boolean
  account: string | null
  opening: number | null
  closing: number | null
  period: { from: string; to: string } | null
  rows: unknown[]
}

/** Parsuje odpowiedź modelu w formacie linii T|…, A|…, O|…, C|…, X. */
export function parseAiLines(text: string): ChunkResult {
  const r: ChunkResult = { notStatement: false, account: null, opening: null, closing: null, period: null, rows: [] }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*]\s*/, '')
    const f = line.split('|').map(x => x.trim())
    if (f[0] === 'X' && f.length === 1) r.notStatement = true
    else if (f[0] === 'A') r.account = r.account ?? (f[1] || null)
    else if (
      f[0] === 'P' &&
      /^\d{4}-\d{2}-\d{2}$/.test(f[1] ?? '') &&
      /^\d{4}-\d{2}-\d{2}$/.test(f[2] ?? '') &&
      f[1] <= f[2]
    )
      r.period = r.period ?? { from: f[1], to: f[2] }
    else if (f[0] === 'O') r.opening = r.opening ?? num(f[1])
    else if (f[0] === 'C') r.closing = num(f[1]) ?? r.closing
    else if (f[0] === 'T' && f.length >= 3) {
      r.rows.push({
        booking_date: f[1] ?? '',
        amount: num(f[2]) ?? NaN,
        currency: f[3] || 'UAH',
        counterparty_name: f[4] || null,
        counterparty_account: f[5] || null,
        title: f[6] || null,
        bank_ref: f[7] || null,
      })
    }
  }
  return r
}

/** Kogo obciąża odczyt AI: firmę albo osobę z kontem prywatnym. */
export type PdfPayer = { companyId: string; userId?: string } | { userId: string; companyId?: undefined }

async function readChunk(chunk: Uint8Array | string, signal: AbortSignal, payer: PdfPayer): Promise<ChunkResult> {
  const { text } = await generateTextTracked(
    { source: 'bank_pdf', ...payer },
    {
      model: MODEL,
      abortSignal: signal,
      maxOutputTokens: 32_000,
      messages: [
        {
          role: 'user',
          content:
            typeof chunk === 'string'
              ? [
                  {
                    type: 'text',
                    text: `${PROMPT}\n\nTekst stron dokumentu (kolumny rozdzielone podwójną spacją):\n\n${maskPesel(chunk)}`,
                  },
                ]
              : [
                  { type: 'file', data: chunk, mediaType: 'application/pdf' },
                  { type: 'text', text: PROMPT },
                ],
        },
      ],
    },
  )
  return parseAiLines(text)
}

const clean = (s: string | null | undefined, max: number) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}

/** Porządkuje i sprawdza operacje (zarówno z AI, jak i odesłane z podglądu przez przeglądarkę). */
export function sanitizeTx(
  list: unknown[],
  max = PDF_MAX_TX,
): { transactions: ParsedTx[]; skipped: number; overLimit: number } {
  const out: ParsedTx[] = []
  let skipped = 0
  for (const raw of list.slice(0, max)) {
    const r = txSchema.safeParse(raw)
    if (!r.success) {
      skipped++
      continue
    }
    const t = r.data
    const d = t.booking_date.trim().slice(0, 10)
    const valid =
      /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && d >= '2000-01-01' && d <= '2100-01-01'
    const amount = Math.round(t.amount * 100) / 100
    if (!valid || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) >= 1e10) {
      skipped++
      continue
    }
    const cur = t.currency.trim().toUpperCase()
    out.push({
      booking_date: d,
      amount,
      currency: /^[A-Z]{3}$/.test(cur) ? cur : 'UAH',
      counterparty_name: clean(t.counterparty_name, 300),
      counterparty_account: clean(t.counterparty_account?.replace(/[\s-]/g, '').toUpperCase(), 40),
      title: clean(t.title, 1000),
      bank_ref: clean(t.bank_ref, 100),
    })
  }
  return { transactions: out, skipped, overLimit: Math.max(0, list.length - max) }
}

export interface PdfPreview extends Omit<ParsedStatement, 'format'> {
  format: 'pdf'
  opening_balance: number | null
  closing_balance: number | null
  /** Okres wyciągu z nagłówka PDF (jeśli AI go odczytało). */
  period: { from: string; to: string } | null
  /** 'history' — historia rachunku / zestawienie operacji (nie wyciąg), odczytana bez AI. */
  source?: 'history' | 'ai'
}

const HISTORY_NOTE =
  'To historia rachunku (zestawienie operacji), nie wyciąg. Operacje możesz zapisać już teraz — gdy później wgrasz wyciąg za ten okres, te same operacje nie zapiszą się drugi raz.'

export async function parsePdfStatement(buf: Uint8Array, payer: PdfPayer): Promise<PdfPreview> {
  const encrypted = isEncryptedPdf(buf)
  // Warstwa tekstowa: rozpoznanie historii rachunku PKO i tekst zabezpieczonych PDF
  let text: Awaited<ReturnType<typeof readPdfText>> | null = null
  try {
    text = await readPdfText(buf, HISTORY_MAX_PAGES)
  } catch (e) {
    if (e instanceof PdfPasswordError)
      throw new PdfUserError('PDF wymaga hasła do otwarcia. Pobierz z banku wersję bez hasła albo wyciąg w MT940/CSV.')
    if (encrypted) throw e
  }
  if (text && isPkoHistory(text.pages)) {
    const h = parsePkoHistory(text.pages)
    const { transactions, skipped, overLimit } = sanitizeTx(h.transactions, HISTORY_MAX_TX)
    const cut = (text.numPages ?? 0) > text.pages.length
    // Za duży plik: wyraźnie, a nie jako „wiersze bez daty” (PKO wypisuje od najnowszych — ucięte są najstarsze)
    if (overLimit || cut)
      throw new PdfUserError(
        `Історія містить ${cut ? `${text.numPages} сторінок (макс. ${HISTORY_MAX_PAGES})` : `${h.transactions.length} операцій (макс. ${HISTORY_MAX_TX})`}. Завантажте з банку історію за коротші періоди (наприклад, по роках) і додайте файли по черзі — нічого не задублюється.`,
      )
    const warnings = [
      HISTORY_NOTE,
      ...h.warnings,
      ...(skipped ? [`Pominięto ${skipped} wierszy bez poprawnej daty lub kwoty`] : []),
    ]
    return {
      format: 'pdf',
      source: 'history',
      account: h.account,
      transactions,
      opening_balance: null,
      closing_balance: null,
      period: h.period,
      warnings,
    }
  }

  let chunks: (Uint8Array | string)[]
  if (encrypted) {
    // Zaszyfrowany PDF (tylko blokada edycji): AI nie odczyta pliku, więc dostaje tekst stron
    const pages = (text?.pages ?? []).map(p => pageToLines(p).join('\n'))
    if (!pages.join('').trim())
      throw new PdfUserError(
        'Nie udało się odczytać tekstu z zabezpieczonego PDF. Pobierz z banku wersję bez zabezpieczeń albo wyciąg w MT940/CSV.',
      )
    const tooMany = tooManyPages(pages.length)
    if (tooMany) throw new PdfUserError(tooMany)
    chunks = []
    for (let i = 0; i < pages.length; i += PAGES_PER_CHUNK)
      chunks.push(pages.slice(i, i + PAGES_PER_CHUNK).join('\n\n--- następna strona ---\n\n'))
  } else {
    const tooMany = tooManyPages(countPages(buf))
    if (tooMany) throw new PdfUserError(tooMany)
    chunks = await splitPdf(buf)
  }
  const signal = AbortSignal.timeout(AI_TIMEOUT_MS)
  const parts = await Promise.all(chunks.map(c => readChunk(c, signal, payer)))
  const warnings: string[] = []
  if (parts.every(p => p.notStatement || !p.rows.length) && parts.some(p => p.notStatement)) {
    return {
      format: 'pdf',
      account: null,
      transactions: [],
      opening_balance: null,
      closing_balance: null,
      period: null,
      warnings: ['Ten PDF nie wygląda na wyciąg bankowy'],
    }
  }
  const { transactions, skipped, overLimit } = sanitizeTx(parts.flatMap(p => p.rows))
  if (skipped) warnings.push(`Pominięto ${skipped} wierszy bez poprawnej daty lub kwoty`)
  if (overLimit)
    warnings.push(
      `У файлі понад ${PDF_MAX_TX} операцій — завантажено перші ${PDF_MAX_TX}. Розділіть виписку на коротші періоди й додайте решту окремо.`,
    )
  // Kontrola: saldo początkowe (pierwszy fragment, który je ma) + suma operacji = saldo końcowe (ostatni fragment)
  const ob = parts.find(p => p.opening !== null)?.opening ?? null
  const cb = [...parts].reverse().find(p => p.closing !== null)?.closing ?? null
  if (ob !== null && cb !== null && transactions.length) {
    const sum = transactions.reduce((s, t) => s + t.amount, 0)
    const diff = Math.round((ob + sum - cb) * 100) / 100
    if (Math.abs(diff) > 0.01)
      warnings.push(
        `Suma operacji nie zgadza się z saldami wyciągu (różnica ${diff.toFixed(2)}). Sprawdź podgląd, czy niczego nie brakuje.`,
      )
  }
  const accRaw = parts.find(p => p.account)?.account
  const acc = accRaw?.replace(/[\s-]/g, '').toUpperCase() || null
  const period = parts.find(p => p.period)?.period ?? null
  return {
    format: 'pdf',
    source: 'ai',
    account: acc,
    transactions,
    opening_balance: ob,
    closing_balance: cb,
    period,
    warnings,
  }
}
