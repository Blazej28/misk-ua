import { ksefApiBase } from '@/lib/ksef/environment'
import { ksefHttp } from '@/lib/ksef/http'
import { sleep } from '@/lib/utils'

const KSEF_BASE = ksefApiBase()

/** KSeF domyślnie zwraca tylko 10 faktur na stronę — zawsze podajemy pageSize. */
const PAGE_SIZE = 250
const FALLBACK_PAGE_SIZE = 100
/** Bezpiecznik: maks. stron na jeden typ i okres (250 × 40 = 10 000). */
const MAX_PAGES = 40
/** KSeF przyjmuje zakres dat najwyżej 3 miesiące. */
export const KSEF_MAX_MONTHS = 3
/** Początek obowiązkowego KSeF 2.0. */
export const KSEF_START_DATE = '2026-02-01'

export class KsefRateLimitError extends Error {
  retryAfter: number
  constructor(retryAfter: number) {
    super(`KSeF ograniczył liczbę zapytań. Spróbuj ponownie za ${Math.ceil(retryAfter / 60)} min.`)
    this.retryAfter = retryAfter
  }
}

/** Komunikat dla użytkownika, gdy serwery KSeF (Ministerstwo Finansów) nie odpowiadają. */
export const KSEF_UNAVAILABLE_MESSAGE =
  'KSeF chwilowo nie odpowiada (serwery Ministerstwa Finansów). Spróbujemy ponownie za kilka minut – nic nie trzeba robić.'

/**
 * Czy błąd oznacza, że KSeF nie odpowiada (przekroczony czas, zerwane połączenie, błąd 5xx po stronie MF),
 * a nie problem z naszym zapytaniem czy uprawnieniami.
 */
export function isKsefUnavailable(e: unknown): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = e as any
  const status = Number(err?.response?.status) || 0
  if (status >= 500) return true
  if (err?.response) return false
  const code = String(err?.code ?? '')
  if (
    [
      'ECONNABORTED',
      'ETIMEDOUT',
      'ECONNRESET',
      'ECONNREFUSED',
      'ENOTFOUND',
      'EAI_AGAIN',
      'EPIPE',
      'ERR_NETWORK',
    ].includes(code)
  )
    return true
  return /timeout|socket hang up|network error/i.test(String(err?.message ?? ''))
}

/** Błąd „KSeF nie odpowiada” – kod synchronizacji przerywa wtedy pobieranie pozostałych typów faktur. */
export class KsefUnavailableError extends Error {
  constructor(public original?: unknown) {
    super(KSEF_UNAVAILABLE_MESSAGE)
  }
}

/** Dzieli zakres na kawałki po maks. 3 miesiące (KSeF nie przyjmuje dłuższych). */
export function splitRange(from: Date, to: Date): Array<{ from: Date; to: Date }> {
  const out: Array<{ from: Date; to: Date }> = []
  let cur = new Date(from)
  while (cur < to) {
    const next = new Date(cur)
    next.setUTCMonth(next.getUTCMonth() + KSEF_MAX_MONTHS)
    next.setUTCDate(next.getUTCDate() - 1)
    const end = next < to ? next : new Date(to)
    out.push({ from: new Date(cur), to: end })
    cur = new Date(end.getTime() + 1)
  }
  return out
}

/**
 * Wszystkie metadane faktur z KSeF dla jednego typu i okresu (≤ 3 miesiące):
 * stronicowanie (hasMore) i dalszy ciąg po ucięciu wyniku (isTruncated).
 */
export async function fetchAllInvoiceMetadata(
  headers: Record<string, string>,
  subjectType: string,
  from: Date,
  to: Date,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const all: any[] = []
  const seen = new Set<string>()
  let pageSize = PAGE_SIZE
  let windowFrom = from.toISOString()
  let page = 0
  // Jedno ponowienie przy szybkim błędzie po stronie KSeF (5xx, zerwane połączenie). Po przekroczeniu czasu
  // nie ponawiamy od razu – to kolejne 25 s czekania, a funkcja ma limit 60 s; ponawia ekran po kilku minutach.
  let retried = false
  for (let i = 0; i < MAX_PAGES; i++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let data: any
    try {
      const res = await ksefHttp.post(
        `${KSEF_BASE}/invoices/query/metadata?sortOrder=Asc&pageOffset=${page}&pageSize=${pageSize}`,
        { subjectType, dateRange: { dateType: 'PermanentStorage', from: windowFrom, to: to.toISOString() } },
        { headers, timeout: 25000 },
      )
      data = res.data
    } catch (e: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const err = e as any
      const status = err?.response?.status
      if (status === 429) {
        const ra = Number(err?.response?.headers?.['retry-after']) || 60
        throw new KsefRateLimitError(ra)
      }
      if (status === 400 && i === 0 && pageSize !== FALLBACK_PAGE_SIZE) {
        pageSize = FALLBACK_PAGE_SIZE
        i--
        continue
      }
      if (isKsefUnavailable(e)) {
        const timedOut = err?.code === 'ECONNABORTED' || /timeout/i.test(String(err?.message ?? ''))
        if (!retried && !timedOut) {
          retried = true
          await sleep(2000)
          i--
          continue
        }
        throw new KsefUnavailableError(e)
      }
      throw e
    }
    for (const inv of data?.invoices ?? []) {
      if (inv?.ksefNumber && !seen.has(inv.ksefNumber)) {
        seen.add(inv.ksefNumber)
        all.push(inv)
      }
    }
    if (data?.isTruncated) {
      // Wynik ucięty przez KSeF: kolejne zapytanie od daty ostatniej faktury.
      const last = (data.invoices ?? []).at(-1)?.permanentStorageDate
      if (!last || last === windowFrom) break
      windowFrom = last
      page = 0
      continue
    }
    if (!data?.hasMore) break
    page++
  }
  return all
}
