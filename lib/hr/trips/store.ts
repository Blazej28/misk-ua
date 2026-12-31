import { rowsIn } from '@/lib/supabase/fetch-all'
import { safeErrorText } from '@/lib/security/safe-error'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  candidateWindow,
  cleanItemInput,
  guessKind,
  itemTotals,
  scoreCandidate,
  type TripCandidate,
  type TripItem,
} from './docs-core'
import { settleTrip, type TripInput } from './core'
import { todayInCountry } from '@/lib/today'
import { BASE_CURRENCY, toBase } from './base-currency'

/**
 * Delegacje – dokumenty przypięte do delegacji (bilety, hotele, dojazdy) i ponowne przeliczenie rozliczenia.
 * Wspólne dla ekranu /hr/delegacje i MiSKI (czat w aplikacji i WhatsApp).
 */

type Row = Record<string, unknown>
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const IN_REFUNDS = ['to_refund', 'no_statement']

const PURCHASE_COLS =
  'id, invoice_number, seller_name, issue_date, gross_amount, currency, refund_status, refund_to, submitted_by'
const DOC_COLS =
  'id, document_type, original_file_name, file_name, description, counterparty, ai_contractor_name, amount, ai_gross_amount, currency, ai_currency, doc_date, ai_issue_date, created_at, refund_status, uploaded_by'

function purchaseLabel(r: Row) {
  return [s(r.seller_name), s(r.invoice_number)].filter(Boolean).join(' · ') || 'Вхідний рахунок'
}
function docLabel(r: Row) {
  return (
    [s(r.counterparty) || s(r.ai_contractor_name), s(r.description) || s(r.original_file_name) || s(r.file_name)]
      .filter(Boolean)
      .join(' · ') || 'Документ'
  )
}
const docAmount = (r: Row) => num(r.amount ?? r.ai_gross_amount)
const docCurrency = (r: Row) => (s(r.currency) || s(r.ai_currency) || BASE_CURRENCY).toUpperCase()
const docDate = (r: Row) => s(r.doc_date) || s(r.ai_issue_date) || s(r.created_at).slice(0, 10) || null

/** Przypięte dokumenty delegacji (z aktualną nazwą i kwotą). Brak tabeli (migracja 275) → pusto. */
export async function loadTripItems(
  supabase: SupabaseClient,
  companyId: string,
  tripIds: string[],
): Promise<Map<string, TripItem[]>> {
  const out = new Map<string, TripItem[]>()
  if (!tripIds.length) return out
  const { data, error } = await rowsIn(tripIds, part =>
    supabase
      .from('business_trip_items')
      .select(
        'id, trip_id, kind, source, purchase_id, document_id, label, amount, currency, amount_base, paid_by, nights',
      )
      .eq('company_id', companyId)
      .in('trip_id', part)
      .order('created_at'),
  )
  if (error || !data) return out
  const pIds = data.flatMap(r => (r.purchase_id ? [r.purchase_id as string] : []))
  const { data: ps, error: pErr } = await rowsIn(pIds, part =>
    supabase.from('ksef_imported_invoices').select('id, issue_date, refund_status').in('id', part),
  )
  // Bez tego wydatek „do zwrotu” wyglądałby jak wolny i zwrócilibyśmy go dwa razy
  if (pErr) throw new Error(pErr.message)
  const pMap = new Map((ps ?? []).map(p => [p.id as string, p]))
  for (const r of data) {
    const p = r.purchase_id ? pMap.get(r.purchase_id as string) : null
    const item: TripItem = {
      id: r.id as string,
      source: r.source as TripItem['source'],
      ref_id: (r.purchase_id ?? r.document_id) as string,
      kind: r.kind as TripItem['kind'],
      paid_by: r.paid_by as TripItem['paid_by'],
      label: s(r.label),
      date: p ? s(p.issue_date) || null : null,
      amount: num(r.amount),
      currency: s(r.currency),
      amount_base: num(r.amount_base),
      nights: r.nights == null ? null : num(r.nights),
      in_refunds: p ? IN_REFUNDS.includes(s(p.refund_status)) : false,
    }
    const list = out.get(r.trip_id as string) ?? []
    list.push(item)
    out.set(r.trip_id as string, list)
  }
  return out
}

/**
 * Z danych formularza robi pełne przypięcia: sprawdza, że dokument jest tej firmy, bierze kwotę i walutę z bazy
 * i przelicza na walutę rozliczenia (kurs z dnia roboczego przed datą dokumentu).
 */
export async function resolveItems(supabase: SupabaseClient, companyId: string, raw: unknown[]): Promise<TripItem[]> {
  const inputs = raw.slice(0, 50).flatMap(v => {
    const c = cleanItemInput(v)
    return c ? [c] : []
  })
  const pIds = [...new Set(inputs.filter(i => i.source === 'purchase').map(i => i.ref_id))]
  const dIds = [...new Set(inputs.filter(i => i.source === 'document').map(i => i.ref_id))]
  const [{ data: ps, error: pErr }, { data: ds, error: dErr }] = await Promise.all([
    pIds.length
      ? supabase.from('ksef_imported_invoices').select(PURCHASE_COLS).eq('company_id', companyId).in('id', pIds)
      : Promise.resolve({ data: [] as Row[], error: null }),
    dIds.length
      ? supabase.from('documents').select(DOC_COLS).eq('company_id', companyId).in('id', dIds)
      : Promise.resolve({ data: [] as Row[], error: null }),
  ])
  if (pErr ?? dErr) throw new Error((pErr ?? dErr)!.message)
  const pMap = new Map(((ps ?? []) as Row[]).map(p => [p.id as string, p]))
  const dMap = new Map(((ds ?? []) as Row[]).map(d => [d.id as string, d]))
  const seen = new Set<string>()
  const out: TripItem[] = []
  for (const i of inputs) {
    if (seen.has(i.ref_id)) continue
    seen.add(i.ref_id)
    const r = i.source === 'purchase' ? pMap.get(i.ref_id) : dMap.get(i.ref_id)
    if (!r) continue
    const amount = i.source === 'purchase' ? num(r.gross_amount) : docAmount(r)
    const currency = i.source === 'purchase' ? (s(r.currency) || BASE_CURRENCY).toUpperCase() : docCurrency(r)
    const date = i.source === 'purchase' ? s(r.issue_date) || null : docDate(r)
    out.push({
      ...i,
      label: i.source === 'purchase' ? purchaseLabel(r) : docLabel(r),
      date,
      amount,
      currency,
      amount_base: await toBase(amount, currency, date),
      in_refunds: IN_REFUNDS.includes(s(r.refund_status)),
    })
  }
  return out
}

/** Czy któryś dokument jest już w innej delegacji – zwraca komunikat albo null. */
export async function itemConflict(
  supabase: SupabaseClient,
  companyId: string,
  tripId: string | null,
  refs: string[],
): Promise<string | null> {
  if (!refs.length) return null
  const base = () => {
    const q = supabase
      .from('business_trip_items')
      .select('trip_id, business_trips(person_name, destination)')
      .eq('company_id', companyId)
    return tripId ? q.neq('trip_id', tripId) : q
  }
  const [{ data: a }, { data: b }] = await Promise.all([base().in('purchase_id', refs), base().in('document_id', refs)])
  const other = [...(a ?? []), ...(b ?? [])][0] as
    { business_trips?: { person_name?: string; destination?: string } | null } | undefined
  if (!other) return null
  const t = other.business_trips
  return `Цей документ уже прикріплено до іншого відрядження${t ? ` (${t.person_name}, ${t.destination})` : ''} – спочатку відкріпіть його там`
}

/** Zastępuje przypięcia delegacji. Dokument przypięty już do innej delegacji → błąd z jej opisem. */
export async function saveTripItems(
  supabase: SupabaseClient,
  o: { companyId: string; tripId: string; items: TripItem[]; userId: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const conflict = await itemConflict(
    supabase,
    o.companyId,
    o.tripId,
    o.items.map(i => i.ref_id),
  )
  if (conflict) return { ok: false, error: conflict }
  const del = await supabase.from('business_trip_items').delete().eq('trip_id', o.tripId).eq('company_id', o.companyId)
  if (del.error) return { ok: false, error: del.error.message }
  if (!o.items.length) return { ok: true }
  const { error } = await supabase.from('business_trip_items').insert(
    o.items.map(i => ({
      company_id: o.companyId,
      trip_id: o.tripId,
      kind: i.kind,
      source: i.source,
      purchase_id: i.source === 'purchase' ? i.ref_id : null,
      document_id: i.source === 'document' ? i.ref_id : null,
      label: i.label.slice(0, 300),
      amount: i.amount,
      currency: i.currency,
      amount_base: i.amount_base,
      paid_by: i.paid_by,
      nights: i.nights,
      created_by: o.userId,
    })),
  )
  return error ? { ok: false, error: safeErrorText(error.message) } : { ok: true }
}

/** Wejście do rozliczenia z zapisanej delegacji (pola formularza trzymane w meals/costs). */
export function tripInputFromRow(t: Row, items: TripItem[]): TripInput {
  const m = (t.meals ?? {}) as Record<string, unknown>
  const costs = (Array.isArray(t.costs) ? t.costs : []) as { amount?: number }[]
  return {
    start: s(m.start) || s(t.start_at).slice(0, 16),
    end: s(m.end) || s(t.end_at).slice(0, 16),
    country: s(t.country) || 'UA',
    dailyUah: num(m.dailyUah),
    dailyEur: num(m.dailyEur),
    rate: num(m.rate),
    meals: { breakfast: num(m.breakfast), lunch: num(m.lunch), dinner: num(m.dinner) },
    hotelAmount: num(m.hotelAmount),
    hotelNights: num(m.hotelNights),
    otherCostsUah: costs.reduce((a, c) => a + num(c.amount), 0),
    advanceUah: num(t.advance),
    docs: itemTotals(items),
  }
}

/** Przelicza zapisaną delegację po zmianie dokumentów (np. MiSKA przypięła hotel). */
export async function recomputeTrip(supabase: SupabaseClient, companyId: string, tripId: string) {
  const { data: t } = await supabase
    .from('business_trips')
    .select('*')
    .eq('id', tripId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!t) return null
  const items = (await loadTripItems(supabase, companyId, [tripId])).get(tripId) ?? []
  const result = settleTrip(tripInputFromRow(t, items))
  await supabase
    .from('business_trips')
    .update({ result, total: result.total, updated_at: new Date().toISOString() })
    .eq('id', tripId)
  return result
}

/**
 * Propozycje dokumentów do delegacji: faktury z Zakupów i pliki z Moich dokumentów z okresu podróży
 * (bilety do 60 dni wcześniej, rachunki do 14 dni po), bez już przypiętych. Z `q` – szuka po nazwie/numerze w całym roku.
 */
export async function tripCandidates(
  supabase: SupabaseClient,
  o: {
    companyId: string
    start: string
    end: string
    personKey: string | null
    q?: string
    tripId?: string | null
    /** Osoba bez „Faktur” / „Dokumentów” (np. sama rola Kadry) – patrz niżej */
    seesPurchases?: boolean
    seesDocuments?: boolean
  },
): Promise<TripCandidate[]> {
  const w = candidateWindow(o.start, o.end)
  const q = (o.q ?? '')
    .replace(/[%,()*]/g, ' ')
    .trim()
    .slice(0, 60)
  const yearAgo = new Date(Date.parse(w.to) - 400 * 86_400_000).toISOString().slice(0, 10)
  const { data: taken } = await supabase
    .from('business_trip_items')
    .select('trip_id, purchase_id, document_id')
    .eq('company_id', o.companyId)
  // Kadry bez dostępu do Faktur i Dokumentów nie przeszukują całej firmy: tylko to, co jest już w tej delegacji,
  // i zakupy oznaczone „Komu zwrócić” na osobę z delegacji (audyt P2-02)
  const inTrip = (k: 'purchase_id' | 'document_id') =>
    ((taken ?? []) as Row[]).flatMap(t => (o.tripId && t.trip_id === o.tripId && t[k] ? [String(t[k])] : []))
  let pq = supabase
    .from('ksef_imported_invoices')
    .select(PURCHASE_COLS)
    .eq('company_id', o.companyId)
    .eq('subject_type', 'Subject2')
    .not('review_status', 'in', '(hidden,rejected)')
    .order('issue_date', { ascending: false })
    .limit(q ? 40 : 300)
  pq = q
    ? pq.gte('issue_date', yearAgo).or(`seller_name.ilike.%${q}%,invoice_number.ilike.%${q}%`)
    : pq.gte('issue_date', w.from).lte('issue_date', w.to)
  if (o.seesPurchases === false) {
    const mine = inTrip('purchase_id')
    if (o.personKey && mine.length) pq = pq.or(`refund_to.eq.${o.personKey},id.in.(${mine.join(',')})`)
    else if (o.personKey) pq = pq.eq('refund_to', o.personKey)
    else pq = pq.in('id', mine)
  }
  let dq = supabase
    .from('documents')
    .select(DOC_COLS)
    .eq('company_id', o.companyId)
    .is('ksef_invoice_id', null)
    .is('duplicate_of', null)
    .is('superseded_at', null)
    .order('created_at', { ascending: false })
    .limit(q ? 40 : 200)
  dq = q
    ? dq
        .gte('created_at', yearAgo)
        .or(
          `counterparty.ilike.%${q}%,ai_contractor_name.ilike.%${q}%,original_file_name.ilike.%${q}%,description.ilike.%${q}%`,
        )
    : dq.gte('created_at', w.from).lte('created_at', w.to + 'T23:59:59Z')
  if (o.seesDocuments === false) dq = dq.in('id', inTrip('document_id'))
  const [{ data: ps, error: pErr }, { data: ds, error: dErr }] = await Promise.all([pq, dq])
  const takenIds = new Set(
    ((taken ?? []) as Row[])
      .filter(t => t.trip_id !== o.tripId)
      .flatMap(t => [t.purchase_id, t.document_id].filter(Boolean) as string[]),
  )
  const out: TripCandidate[] = []
  for (const r of (ps ?? []) as Row[]) {
    if (takenIds.has(r.id as string)) continue
    const label = purchaseLabel(r)
    const kind = guessKind(s(r.seller_name))
    const date = s(r.issue_date) || null
    const byPerson = !!o.personKey && r.refund_to === o.personKey
    const sc = scoreCandidate({ date, start: o.start, end: o.end, kind, byPerson })
    if (!q && sc.score < 3) continue
    const amount = num(r.gross_amount)
    const currency = (s(r.currency) || BASE_CURRENCY).toUpperCase()
    out.push({
      source: 'purchase',
      ref_id: r.id as string,
      kind,
      paid_by: IN_REFUNDS.includes(s(r.refund_status)) || r.refund_to ? 'employee' : 'company',
      label,
      date,
      amount,
      currency,
      amount_base: currency === BASE_CURRENCY ? amount : 0,
      nights: null,
      in_refunds: IN_REFUNDS.includes(s(r.refund_status)),
      ...sc,
    })
  }
  for (const r of (ds ?? []) as Row[]) {
    if (takenIds.has(r.id as string)) continue
    const label = docLabel(r)
    const kind = guessKind(`${label} ${s(r.document_type)}`)
    const date = docDate(r)
    const sc = scoreCandidate({ date, start: o.start, end: o.end, kind, byPerson: false })
    if (!q && sc.score < 3) continue
    const amount = docAmount(r)
    const currency = docCurrency(r)
    out.push({
      source: 'document',
      ref_id: r.id as string,
      kind,
      paid_by: 'employee',
      label,
      date,
      amount,
      currency,
      amount_base: currency === BASE_CURRENCY ? amount : 0,
      nights: null,
      ...sc,
    })
  }
  return out.sort((a, b) => b.score - a.score || (b.date ?? '').localeCompare(a.date ?? '')).slice(0, 30)
}

/** Po „Oznacz jako wypłaconą”: faktury z Zakupów zwrócone w delegacji znikają z Zestawienia zwrotów. */
export async function closeTripRefunds(supabase: SupabaseClient, companyId: string, tripId: string, paid: boolean) {
  const { data } = await supabase
    .from('business_trip_items')
    .select('purchase_id')
    .eq('trip_id', tripId)
    .eq('company_id', companyId)
    .eq('paid_by', 'employee')
    .not('purchase_id', 'is', null)
  const ids = (data ?? []).map(r => r.purchase_id as string)
  if (!ids.length) return
  if (paid)
    await supabase
      .from('ksef_imported_invoices')
      .update({ refund_status: 'refunded', refunded_at: todayInCountry() })
      .eq('company_id', companyId)
      .in('id', ids)
      .in('refund_status', IN_REFUNDS)
  else
    await supabase
      .from('ksef_imported_invoices')
      .update({ refund_status: 'to_refund', refunded_at: null })
      .eq('company_id', companyId)
      .in('id', ids)
      .eq('refund_status', 'refunded')
}

/** Id faktur zwracanych w delegacjach (do pominięcia w Zestawieniu zwrotów, żeby nie zwrócić dwa razy). */
export async function tripRefundPurchaseIds(supabase: SupabaseClient, companyId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('business_trip_items')
    .select('purchase_id')
    .eq('company_id', companyId)
    .eq('paid_by', 'employee')
    .not('purchase_id', 'is', null)
  if (error) return new Set()
  return new Set((data ?? []).map(r => r.purchase_id as string))
}
