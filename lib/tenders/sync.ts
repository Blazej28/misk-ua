/**
 * Przetargi publiczne: codzienne pobieranie z darmowych, publicznych API.
 *  - e-Zamówienia / Biuletyn Zamówień Publicznych (BZP): ogłoszenia o zamówieniu (krajowe, poniżej progów UE)
 *    i ogłoszenia o wyniku postępowania (kto wygrał, za ile),
 *  - TED (Dziennik Urzędowy UE): ogłoszenia polskich zamawiających powyżej progów UE.
 * Stan (kursor) każdego źródła w public_tender_sync, więc kolejne wywołania dobierają tylko nowe ogłoszenia.
 * Pierwsze uruchomienie pobiera ostatni miesiąc (wyniki: 14 dni) – może to zająć kilka wywołań.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { bzpResultRow, parseBzpNotice, parseBzpResult, parseTedNotice, type BzpNotice, type TenderRow } from './parse'

const BZP_API = 'https://ezamowienia.gov.pl/mo-board/api/v1/notice'
const TED_API = 'https://api.ted.europa.eu/v3/notices/search'
const BZP_PAGE = 100
const DAY = 86_400_000
const UA = 'MojaSuperKsiegowa/1.0 (+https://mojasuperksiegowa.pl)'

const TED_FIELDS_MIN = [
  'publication-number',
  'notice-title',
  'title-proc',
  'buyer-name',
  'buyer-city',
  'deadline-receipt-tender-date-lot',
  'classification-cpv',
  'place-of-performance',
  'links',
  'estimated-value-lot',
  'estimated-value-cur-lot',
  'document-url-lot',
  'submission-url-lot',
  'publication-date',
  'procedure-identifier',
  'contract-nature',
]
const TED_FIELDS = [...TED_FIELDS_MIN, 'deadline-receipt-tender-time-lot', 'estimated-value-proc', 'estimated-value-cur-proc', 'description-proc']

/** Format daty dla API BZP: 2026-11-30T07:54:51 (UTC, bez strefy). */
const bzpTime = (ms: number) => new Date(ms).toISOString().slice(0, 19)

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Odstęp między zapytaniami do BZP: API odpowiada 403, gdy pytamy za często. */
const BZP_GAP_MS = 4_000
let lastBzpCall = 0

export async function fetchBzp(
  type: 'ContractNotice' | 'TenderResultNotice',
  fromMs: number,
  toMs: number,
  size = BZP_PAGE,
  deadline = Date.now() + 45_000,
): Promise<BzpNotice[]> {
  const url = `${BZP_API}?NoticeType=${type}&PublicationDateFrom=${bzpTime(fromMs)}&PublicationDateTo=${bzpTime(toMs)}&PageSize=${size}`
  let res: Response | null = null
  // Ograniczenie liczby zapytań: odstęp między wywołaniami, a przy 403/429 dłuższa przerwa i ponowienie
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lastBzpCall + BZP_GAP_MS - Date.now()
    if (wait > 0) await sleep(wait)
    lastBzpCall = Date.now()
    res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(45_000), cache: 'no-store' })
    if (res.status !== 403 && res.status !== 429) break
    const backoff = 20_000 * (attempt + 1)
    if (Date.now() + backoff > deadline - 50_000) break
    await sleep(backoff)
  }
  if (!res || !res.ok) throw new Error(`BZP ${type}: HTTP ${res?.status}`)
  const data = (await res.json()) as unknown
  if (!Array.isArray(data)) throw new Error(`BZP ${type}: nieoczekiwana odpowiedź`)
  return data as BzpNotice[]
}

interface SyncState {
  source: string
  cursor_at: string | null
}

async function getState(db: SupabaseClient, source: string): Promise<SyncState | null> {
  const { data } = await db.from('public_tender_sync').select('source, cursor_at').eq('source', source).maybeSingle()
  return (data as SyncState | null) ?? null
}

async function setState(db: SupabaseClient, source: string, cursorAt: string | null, result: Record<string, unknown>) {
  await db.from('public_tender_sync').upsert({ source, cursor_at: cursorAt, last_run_at: new Date().toISOString(), last_result: result }, { onConflict: 'source' })
}

async function upsertRows(db: SupabaseClient, rows: TenderRow[]): Promise<number> {
  // Bez dubli w jednej paczce (to samo ogłoszenie na granicy dwóch stron)
  const unique = [...new Map(rows.map(r => [`${r.source}|${r.source_id}`, r])).values()]
  let saved = 0
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200).map(r => ({ ...r, updated_at: new Date().toISOString() }))
    const { error } = await db.from('public_tenders').upsert(chunk, { onConflict: 'source,source_id' })
    if (error) throw new Error(`zapis przetargów: ${error.message}`)
    saved += chunk.length
  }
  return saved
}

/**
 * Przechodzi kolejne strony BZP od kursora do teraz (API sortuje rosnąco po dacie publikacji i nie ma
 * numeracji stron – następna strona zaczyna się od daty ostatniego ogłoszenia).
 */
async function walkBzp(
  db: SupabaseClient,
  source: 'bzp' | 'bzp_results',
  type: 'ContractNotice' | 'TenderResultNotice',
  backDays: number,
  deadline: number,
  handle: (batch: BzpNotice[]) => Promise<number>,
) {
  const state = await getState(db, source)
  const floor = Date.now() - backDays * DAY
  let cursor = Math.max(state?.cursor_at ? Date.parse(state.cursor_at) : floor, floor)
  let fetched = 0
  let saved = 0
  let done = false
  let error: string | null = null
  while (Date.now() < deadline - 20_000) {
    const now = Date.now()
    let batch: BzpNotice[]
    try {
      batch = await fetchBzp(type, cursor, now, BZP_PAGE, deadline)
    } catch (e) {
      error = (e as Error).message
      break
    }
    fetched += batch.length
    saved += await handle(batch)
    if (batch.length < BZP_PAGE) {
      // Koniec: następnym razem zaczynamy trochę wcześniej (ogłoszenia publikowane z opóźnieniem); dubli nie będzie
      cursor = now - 2 * 3_600_000
      done = true
      break
    }
    const last = Date.parse(batch[batch.length - 1].publicationDate)
    const next = Math.floor(last / 1000) * 1000
    cursor = next > cursor ? next : cursor + 1000
    await setState(db, source, new Date(cursor).toISOString(), { fetched, saved, done: false })
  }
  await setState(db, source, new Date(cursor).toISOString(), { fetched, saved, done, error })
  return { fetched, saved, done, error }
}

export async function syncBzpNotices(db: SupabaseClient, deadline: number) {
  return walkBzp(db, 'bzp', 'ContractNotice', 31, deadline, async batch => {
    const rows = batch.map(parseBzpNotice).filter((r): r is TenderRow => r !== null)
    return upsertRows(db, rows)
  })
}

/** Wyniki: dopisywane do przetargu z listy (po identyfikatorze postępowania); roboty budowlane bez pary – jako osobny wiersz. */
export async function syncBzpResults(db: SupabaseClient, deadline: number) {
  return walkBzp(db, 'bzp_results', 'TenderResultNotice', 14, deadline, async batch => {
    const ids = [...new Set(batch.map(n => n.tenderId).filter(Boolean) as string[])]
    const known = new Map<string, string[]>()
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await db.from('public_tenders').select('id, tender_id').eq('kind', 'notice').in('tender_id', ids.slice(i, i + 100))
      for (const r of (data ?? []) as { id: string; tender_id: string }[]) known.set(r.tender_id, [...(known.get(r.tender_id) ?? []), r.id])
    }
    let saved = 0
    const standalone: (TenderRow & Record<string, unknown>)[] = []
    for (const n of batch) {
      const result = parseBzpResult(n)
      if (!result) continue
      const match = n.tenderId ? known.get(n.tenderId) : undefined
      if (match?.length) {
        const { error } = await db.from('public_tenders').update({ ...result, updated_at: new Date().toISOString() }).in('id', match)
        if (!error) saved += match.length
      } else if ((n.orderType ?? '').toLowerCase() === 'works') {
        const row = bzpResultRow(n)
        if (row) standalone.push({ ...row, ...result })
      }
    }
    if (standalone.length) saved += await upsertRows(db, standalone)
    return saved
  })
}

const tedDay = (ms: number) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '')

async function tedSearch(body: Record<string, unknown>): Promise<{ notices: Record<string, unknown>[]; iterationNextToken?: string | null }> {
  const send = (fields: string[]) =>
    fetch(TED_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': UA },
      body: JSON.stringify({ ...body, fields }),
      signal: AbortSignal.timeout(45_000),
      cache: 'no-store',
    })
  const wanted = (body.fields as string[] | undefined) ?? TED_FIELDS
  let res = await send(body.query && String(body.query).startsWith('publication-number=') ? TED_TEXT_FIELDS : wanted)
  // Gdyby TED nie znał któregoś z dodatkowych pól – ponów z podstawowym zestawem
  if (res.status === 400) res = await send(TED_FIELDS_MIN)
  if (!res.ok) throw new Error(`TED: HTTP ${res.status}`)
  return (await res.json()) as { notices: Record<string, unknown>[]; iterationNextToken?: string | null }
}

export async function syncTed(db: SupabaseClient, deadline: number) {
  const state = await getState(db, 'ted')
  const floor = Date.now() - 31 * DAY
  const from = Math.max(state?.cursor_at ? Date.parse(state.cursor_at) : floor, floor)
  const query = `buyer-country=POL AND notice-type IN (cn-standard cn-social) AND publication-date>=${tedDay(from)}`
  let token: string | null | undefined
  let fetched = 0
  let saved = 0
  let done = false
  let error: string | null = null
  for (let page = 0; page < 60 && Date.now() < deadline - 20_000; page++) {
    let data
    try {
      data = await tedSearch({ query, limit: 250, scope: 'ACTIVE', paginationMode: 'ITERATION', ...(token ? { iterationNextToken: token } : {}) })
    } catch (e) {
      error = (e as Error).message
      break
    }
    const notices = data.notices ?? []
    fetched += notices.length
    const rows = notices.map(parseTedNotice).filter((r): r is TenderRow => r !== null)
    // Ten sam przetarg bywa i w BZP, i w TED: zostawiamy wersję z BZP
    const keys = [...new Set(rows.map(r => r.dedupe_key).filter(k => k.length >= 25))]
    const dup = new Set<string>()
    for (let i = 0; i < keys.length; i += 100) {
      const { data: hit } = await db.from('public_tenders').select('dedupe_key').eq('source', 'bzp').in('dedupe_key', keys.slice(i, i + 100))
      for (const h of (hit ?? []) as { dedupe_key: string }[]) dup.add(h.dedupe_key)
    }
    saved += await upsertRows(db, rows.filter(r => !dup.has(r.dedupe_key)))
    token = data.iterationNextToken
    if (!token || notices.length === 0) {
      done = true
      break
    }
  }
  // Kursor: dzień wstecz (TED publikuje paczkami; upsert nie robi dubli)
  await setState(db, 'ted', new Date(done ? Date.now() - DAY : from).toISOString(), { fetched, saved, done, error })
  return { fetched, saved, done, error }
}

/** Sprzątanie: przetargi po terminie i wyniki starsze niż 90 dni (lista ma być aktualna, a baza mała). */
export async function purgeOldTenders(db: SupabaseClient) {
  const cutoff = new Date(Date.now() - 90 * DAY).toISOString()
  // Przetargi obserwowane i z ofertą firmy (archiwum, statystyki) zostają na zawsze; ukryte można usunąć
  const { data: kept } = await db.from('public_tender_marks').select('tender_id').neq('status', 'hidden')
  const keep = [...new Set(((kept ?? []) as { tender_id: string }[]).map(m => m.tender_id))]
  let q = db.from('public_tenders').delete({ count: 'exact' }).lt('published_at', cutoff)
  if (keep.length) q = q.not('id', 'in', `(${keep.join(',')})`)
  const { count, error } = await q
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function runTenderSync(db: SupabaseClient, deadline: number) {
  const ted = await syncTed(db, Math.min(deadline, Date.now() + 60_000)).catch(e => ({ error: (e as Error).message }))
  const notices = await syncBzpNotices(db, deadline).catch(e => ({ error: (e as Error).message, done: false }))
  const results = await syncBzpResults(db, deadline).catch(e => ({ error: (e as Error).message, done: false }))
  const purged = await purgeOldTenders(db).catch(() => 0)
  const done = 'done' in notices && notices.done === true && 'done' in results && results.done === true
  return { ted, notices, results, purged, done }
}

const TED_TEXT_FIELDS = [
  'notice-title',
  'title-proc',
  'description-proc',
  'title-lot',
  'description-lot',
  'buyer-name',
  'buyer-city',
  'deadline-receipt-tender-date-lot',
  'classification-cpv',
  'estimated-value-lot',
  'estimated-value-cur-lot',
  'document-url-lot',
  'submission-url-lot',
]

/** Treść ogłoszenia TED z oficjalnego API (gdy PDF z serwisu TED nie da się pobrać z serwera). */
export async function tedNoticeText(publicationNumber: string): Promise<string | null> {
  const data = await tedSearch({ query: `publication-number=${publicationNumber}`, limit: 1, fields: undefined }).catch(() => null)
  const n = data?.notices?.[0]
  if (!n) return null
  const pick = (v: unknown): string => {
    if (v == null) return ''
    if (typeof v === 'string' || typeof v === 'number') return String(v)
    if (Array.isArray(v)) return [...new Set(v.map(pick).filter(Boolean))].join('\n')
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>
      return pick(o.pol ?? o.POL ?? o.mul ?? o.eng ?? Object.values(o)[0])
    }
    return ''
  }
  const lines = Object.entries(n)
    .filter(([k]) => k !== 'links')
    .map(([k, v]) => `${k}: ${pick(v)}`)
    .filter(l => !l.endsWith(': '))
  return lines.length ? lines.join('\n') : null
}
