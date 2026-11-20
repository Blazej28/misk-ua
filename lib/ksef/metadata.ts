import axios from 'axios'

const KSEF_BASE = 'https://api.ksef.mf.gov.pl/v2'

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
  for (let i = 0; i < MAX_PAGES; i++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let data: any
    try {
      const res = await axios.post(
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
