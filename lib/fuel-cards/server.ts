import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, chunks } from '@/lib/supabase/fetch-all'
import { isDate, isUuid, str } from '@/lib/vehicle-history/core'
import { formatRegistration, normalizeRegistration } from '@/lib/vehicles/core'
import { dedupeKeys, type FuelRow, type FuelTx } from './core'

/**
 * Karty paliwowe – zapis i odczyt z bazy (tylko serwer, service_role).
 * Transakcja z przypisanym autem ma wpis w historii auta (vehicle_events), żeby spalanie i koszty w „Pojazdach”
 * liczyły się same. Gdy to samo tankowanie ktoś już wpisał (np. zdjęcie paragonu), łączymy się z tamtym wpisem.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

const TX_COLS =
  'id, card_id, card_number, tx_date, tx_time, registration, driver, product, kind, liters, amount, currency, odometer, station, receipt, vehicle_id, import_id, event_id, event_own, created_at'
type TxRow = FuelTx & { event_id: string | null; event_own: boolean }
const txRow = (r: unknown): TxRow => {
  const t = r as TxRow
  return {
    ...t,
    liters: t.liters == null ? null : Number(t.liters),
    amount: t.amount == null ? null : Number(t.amount),
  }
}

export interface FuelCard {
  id: string
  number: string
  provider: string | null
  vehicle_id: string | null
  driver: string | null
  active: boolean
}
const CARD_COLS = 'id, number, provider, vehicle_id, driver, active'

async function cards(companyId: string) {
  const { data, error } = await allRows(
    db().from('fuel_cards').select(CARD_COLS).eq('company_id', companyId).order('number'),
  )
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as FuelCard[]
}
async function vehicles(companyId: string) {
  const { data, error } = await allRows(
    db()
      .from('vehicles')
      .select('id, registration, make, model, driver_name, archived_at')
      .eq('company_id', companyId)
      .order('registration'),
  )
  if (error) throw new Error(error.message)
  return (data ?? []).map(v => ({
    id: v.id as string,
    registration: v.registration as string,
    name: [formatRegistration(v.registration as string), v.make, v.model].filter(Boolean).join(' '),
    archived: !!v.archived_at,
  }))
}

export async function overview(companyId: string, from: string, to: string) {
  try {
    const [cardList, vehicleList, tx] = await Promise.all([
      cards(companyId),
      vehicles(companyId),
      allRows(
        db()
          .from('fuel_card_transactions')
          .select(TX_COLS)
          .eq('company_id', companyId)
          .gte('tx_date', from)
          .lte('tx_date', to)
          .order('tx_date', { ascending: false })
          .order('tx_time', { ascending: false }),
      ),
    ])
    if (tx.error) return { error: tx.error.message }
    return { cards: cardList, vehicles: vehicleList, transactions: (tx.data ?? []).map(txRow) }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/* ---------- wpisy w historii auta ---------- */

const DUP_LITERS = 0.06

/** Dopisuje transakcje do historii aut: nowy wpis albo połączenie z tankowaniem dodanym wcześniej ręcznie. */
async function addToVehicles(companyId: string, txs: TxRow[], userId: string): Promise<string | null> {
  const todo = txs.filter(t => t.vehicle_id && !t.event_id)
  if (!todo.length) return null
  const days = todo.map(t => t.tx_date).sort()
  const { data: existing, error } = await allRows(
    db()
      .from('vehicle_events')
      .select('id, vehicle_id, event_date, liters')
      .eq('company_id', companyId)
      .eq('kind', 'fuel')
      .gte('event_date', days[0])
      .lte('event_date', days[days.length - 1])
      .not('liters', 'is', null),
  )
  if (error) return error.message
  const { data: linked, error: linkedError } = await allRows(
    db().from('fuel_card_transactions').select('event_id').eq('company_id', companyId).not('event_id', 'is', null),
  )
  if (linkedError) return linkedError.message
  const taken = new Set((linked ?? []).map(l => l.event_id as string))
  const events: Record<string, unknown>[] = []
  const links: { id: string; event_id: string; event_own: boolean }[] = []
  for (const t of todo) {
    const same =
      t.kind === 'fuel' && t.liters !== null
        ? (existing ?? []).find(
            e =>
              !taken.has(e.id as string) &&
              e.vehicle_id === t.vehicle_id &&
              e.event_date === t.tx_date &&
              Math.abs(Number(e.liters) - t.liters!) <= DUP_LITERS,
          )
        : undefined
    if (same) {
      taken.add(same.id as string)
      links.push({ id: t.id, event_id: same.id as string, event_own: false })
      continue
    }
    const id = crypto.randomUUID()
    const fuel = t.kind === 'fuel' && (t.liters ?? 0) >= 0
    events.push({
      id,
      company_id: companyId,
      vehicle_id: t.vehicle_id,
      kind: fuel ? 'fuel' : 'other',
      status: 'done',
      event_date: t.tx_date,
      odometer: t.odometer,
      liters: fuel ? t.liters : null,
      amount: t.amount,
      currency: t.currency,
      station: t.station,
      notes: ['Karta paliwowa', t.product, t.receipt].filter(Boolean).join(', '),
      source: 'upload',
      created_by: userId,
    })
    links.push({ id: t.id, event_id: id, event_own: true })
  }
  for (const part of chunks(events, 500)) {
    const { error: e } = await db().from('vehicle_events').insert(part)
    if (e) return e.message
  }
  // Wpis w historii auta dostaje tylko pierwsze z równoczesnych żądań (dwa okna, podwójne kliknięcie). Wpisy, których
  // transakcja nie wzięła, usuwamy: inaczej jedno tankowanie liczyłoby się w kosztach auta kilka razy.
  const lost: string[] = []
  let failed: string | null = null
  for (const part of chunks(links, 20)) {
    const res = await Promise.all(
      part.map(l =>
        db()
          .from('fuel_card_transactions')
          .update({ event_id: l.event_id, event_own: l.event_own })
          .eq('company_id', companyId)
          .eq('id', l.id)
          .is('event_id', null)
          .select('id'),
      ),
    )
    res.forEach((r, i) => {
      if (r.error) failed ??= r.error.message
      if ((r.error || !r.data?.length) && part[i].event_own) lost.push(part[i].event_id)
    })
  }
  for (const part of chunks(lost, 100)) {
    const { error: e } = await db().from('vehicle_events').delete().eq('company_id', companyId).in('id', part)
    if (e) return e.message
  }
  return failed
}

/** Usuwa z historii aut wpisy utworzone przez te transakcje (dodanych ręcznie nie rusza). */
async function removeFromVehicles(companyId: string, txs: TxRow[]): Promise<string | null> {
  for (const part of chunks(
    txs.filter(t => t.event_id && t.event_own).map(t => t.event_id!),
    100,
  )) {
    const { error } = await db().from('vehicle_events').delete().eq('company_id', companyId).in('id', part)
    if (error) return error.message
  }
  return null
}

/* ---------- import ---------- */

const MAX_ROWS = 5000
const text = (v: unknown, max: number) => str(v, max)

function cleanRow(v: unknown): FuelRow | null {
  const r = (v ?? {}) as Record<string, unknown>
  if (!isDate(r.tx_date)) return null
  const n = (x: unknown, lim: number) => {
    const y = typeof x === 'number' && Number.isFinite(x) ? x : null
    return y !== null && Math.abs(y) < lim ? Math.round(y * 100) / 100 : null
  }
  const liters = n(r.liters, 100_000)
  const amount = n(r.amount, 1e8)
  if (liters === null && amount === null) return null
  const odo = n(r.odometer, 5_000_000)
  return {
    tx_date: r.tx_date as string,
    tx_time: /^\d{2}:\d{2}$/.test(String(r.tx_time)) ? String(r.tx_time) : null,
    card_number: text(r.card_number, 40),
    registration: normalizeRegistration(text(r.registration, 20)) || null,
    driver: text(r.driver, 120),
    product: text(r.product, 120),
    kind: r.kind === 'fuel' ? 'fuel' : 'other',
    liters,
    amount,
    currency: /^[A-Z]{3}$/.test(String(r.currency)) ? String(r.currency) : 'UAH',
    odometer: odo !== null && odo > 0 ? Math.round(odo) : null,
    station: text(r.station, 160),
    receipt: text(r.receipt, 60),
  }
}

export async function importTransactions(
  companyId: string,
  b: Record<string, unknown>,
  userId: string,
): Promise<R<{ import_id: string; added: number; repeated: number; without_vehicle: number }>> {
  if (!Array.isArray(b.rows) || !b.rows.length) return { error: 'W pliku nie ma transakcji.' }
  if (b.rows.length > MAX_ROWS) return { error: 'Plik ma ponad 5000 transakcji. Podziel go na krótsze okresy.' }
  const rows = b.rows.map(cleanRow).filter((r): r is FuelRow => !!r)
  if (!rows.length) return { error: 'W pliku nie ma transakcji z datą i kwotą albo litrami.' }
  const provider = str(b.provider, 60)
  try {
    let cardList = await cards(companyId)
    const vehicleList = await vehicles(companyId)
    const byReg = new Map(vehicleList.map(v => [normalizeRegistration(v.registration), v.id]))
    // Nowe numery kart zakładają się same; auto z pierwszego wiersza z rejestracją, którą znamy
    const known = new Set(cardList.map(c => c.number))
    const fresh = [...new Set(rows.map(r => r.card_number).filter((x): x is string => !!x && !known.has(x)))]
    if (fresh.length) {
      const { error } = await db()
        .from('fuel_cards')
        .upsert(
          fresh.map(number => {
            const own = rows.filter(r => r.card_number === number)
            const reg = own.find(r => r.registration && byReg.has(r.registration))?.registration
            return {
              company_id: companyId,
              number,
              provider,
              vehicle_id: reg ? byReg.get(reg) : null,
              driver: own.find(r => r.driver)?.driver ?? null,
            }
          }),
          { onConflict: 'company_id,number', ignoreDuplicates: true },
        )
      if (error) return { error: error.message }
      cardList = await cards(companyId)
    }
    const cardBy = new Map(cardList.map(c => [c.number, c]))
    const keys = dedupeKeys(rows)
    const importId = crypto.randomUUID()
    const added: TxRow[] = []
    for (const part of chunks(
      rows.map((r, i) => {
        const card = r.card_number ? cardBy.get(r.card_number) : undefined
        return {
          ...r,
          company_id: companyId,
          card_id: card?.id ?? null,
          vehicle_id: (r.registration && byReg.get(r.registration)) || card?.vehicle_id || null,
          import_id: importId,
          dedupe_key: crypto.createHash('sha256').update(keys[i]).digest('hex'),
          created_by: userId,
        }
      }),
      500,
    )) {
      const { data, error } = await db()
        .from('fuel_card_transactions')
        .upsert(part, { onConflict: 'company_id,dedupe_key', ignoreDuplicates: true })
        .select(TX_COLS)
      if (error) return { error: error.message }
      added.push(...(data ?? []).map(txRow))
    }
    const failed = await addToVehicles(companyId, added, userId)
    if (failed) return { error: failed }
    return {
      import_id: importId,
      added: added.length,
      repeated: rows.length - added.length,
      without_vehicle: added.filter(t => !t.vehicle_id).length,
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

async function txsBy(companyId: string, column: 'import_id' | 'card_id', id: string): Promise<TxRow[]> {
  const { data, error } = await allRows(
    db().from('fuel_card_transactions').select(TX_COLS).eq('company_id', companyId).eq(column, id),
  )
  if (error) throw new Error(error.message)
  return (data ?? []).map(txRow)
}

/** Cofnięcie importu: usuwa jego transakcje i wpisy, które dodał do historii aut. */
export async function undoImport(companyId: string, importId: string): Promise<R<{ removed: number }>> {
  if (!isUuid(importId)) return { error: 'Nie znaleziono importu.' }
  try {
    const txs = await txsBy(companyId, 'import_id', importId)
    const failed = await removeFromVehicles(companyId, txs)
    if (failed) return { error: failed }
    const { error } = await db()
      .from('fuel_card_transactions')
      .delete()
      .eq('company_id', companyId)
      .eq('import_id', importId)
    return error ? { error: error.message } : { removed: txs.length }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

async function ownVehicle(companyId: string, v: unknown): Promise<string | null | undefined> {
  if (v === null || v === '') return null
  if (!isUuid(v)) return undefined
  const { data } = await db().from('vehicles').select('id').eq('company_id', companyId).eq('id', v).maybeSingle()
  return (data?.id as string | undefined) ?? undefined
}

/** Karta: auto, kierowca, operator. Nowe auto dostają też transakcje tej karty, które go jeszcze nie mają. */
export async function updateCard(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
  userId: string,
): Promise<R<FuelCard & { filled: number }>> {
  const patch: Record<string, unknown> = {}
  if ('driver' in b) patch.driver = str(b.driver, 120)
  if ('provider' in b) patch.provider = str(b.provider, 60)
  if (typeof b.active === 'boolean') patch.active = b.active
  if ('vehicle_id' in b) {
    const v = await ownVehicle(companyId, b.vehicle_id)
    if (v === undefined) return { error: 'Nie znaleziono auta.' }
    patch.vehicle_id = v
  }
  if (!Object.keys(patch).length) return { error: 'Nie ma czego zapisać.' }
  const { data, error } = await db()
    .from('fuel_cards')
    .update(patch)
    .eq('company_id', companyId)
    .eq('id', id)
    .select(CARD_COLS)
    .single()
  if (error) return { error: error.message }
  let filled = 0
  if (patch.vehicle_id) {
    try {
      const txs = (await txsBy(companyId, 'card_id', id)).filter(t => !t.vehicle_id)
      filled = txs.length
      for (const part of chunks(txs, 100)) {
        const { error: e } = await db()
          .from('fuel_card_transactions')
          .update({ vehicle_id: patch.vehicle_id })
          .eq('company_id', companyId)
          .in(
            'id',
            part.map(t => t.id),
          )
        if (e) return { error: e.message }
      }
      const failed = await addToVehicles(
        companyId,
        txs.map(t => ({ ...t, vehicle_id: patch.vehicle_id as string })),
        userId,
      )
      if (failed) return { error: failed }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }
  return { ...(data as unknown as FuelCard), filled }
}

/** Zmiana auta przy jednej transakcji (np. karta zastępcza): wpis przechodzi do historii właściwego auta. */
export async function assignVehicle(
  companyId: string,
  id: string,
  vehicle: unknown,
  userId: string,
): Promise<R<{ ok: true }>> {
  const v = await ownVehicle(companyId, vehicle)
  if (v === undefined) return { error: 'Nie znaleziono auta.' }
  const { data } = await db()
    .from('fuel_card_transactions')
    .select(TX_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (!data) return { error: 'Nie znaleziono transakcji.' }
  const tx = txRow(data)
  // Najpierw odpinamy wpis, potem go usuwamy: gdy ktoś zmienił auto w tej samej chwili, przerywamy bez zmian
  let q = db()
    .from('fuel_card_transactions')
    .update({ vehicle_id: v, event_id: null, event_own: false })
    .eq('company_id', companyId)
    .eq('id', id)
  q = tx.event_id ? q.eq('event_id', tx.event_id) : q.is('event_id', null)
  const { data: mine, error } = await q.select('id')
  if (error) return { error: error.message }
  if (!mine?.length) return { error: 'Tę transakcję ktoś właśnie zmienił. Odśwież stronę.' }
  const failed = await removeFromVehicles(companyId, [tx])
  if (failed) return { error: failed }
  const e = await addToVehicles(companyId, [{ ...tx, vehicle_id: v, event_id: null, event_own: false }], userId)
  return e ? { error: e } : { ok: true }
}
