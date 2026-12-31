import { FIN_CURRENCY } from './financing-texts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  balanceOf,
  suggestFor,
  type Financing,
  type FinancingBalance,
  type FinancingSuggestion,
  type FinTx,
} from './core'
import { round2 } from '@/lib/utils'
import { filterTxQuery, NO_BANK_LIMITS, type BankVisibility } from '@/lib/bank/accountant-visibility'
import { allRows } from '@/lib/supabase/fetch-all'
import { txRpc } from '@/lib/supabase/tx-rpc'

/**
 * Pożyczki i użyczenia: rejestr (company_financing), pliki umów (company_financing_files)
 * i operacje z wyciągu przypięte przez bank_transactions.financing_id (migracja 200).
 */

type Db = ReturnType<typeof createServiceRoleClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

export const FINANCING_BUCKET = 'invoice-attachments'
const FIN_COLS =
  'id, company_id, kind, lender_type, lender_name, lender_nip, match_hint, agreed_amount, interest_rate, start_date, repay_date, notes'
const TX_COLS =
  'id, booking_date, amount, currency, title, counterparty_name, counterparty_account, status, matched_amount, transfer_kind'

export const isMissingFinancing = (msg: string | undefined) =>
  !!msg && /company_financing|financing_id/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)

const toFin = (r: Row): Financing => ({
  ...(r as Financing),
  agreed_amount: r.agreed_amount === null || r.agreed_amount === undefined ? null : Number(r.agreed_amount),
  interest_rate: r.interest_rate === null || r.interest_rate === undefined ? null : Number(r.interest_rate),
})
const toTx = (r: Row): FinTx & { status: string; matched_amount: number; transfer_kind: string | null } => ({
  id: r.id,
  booking_date: r.booking_date,
  amount: Number(r.amount),
  currency: r.currency ?? null,
  title: r.title ?? null,
  counterparty_name: r.counterparty_name ?? null,
  counterparty_account: r.counterparty_account ?? null,
  status: r.status,
  matched_amount: Number(r.matched_amount ?? 0),
  transfer_kind: r.transfer_kind ?? null,
})

export async function financingList(db: Db, companyId: string): Promise<Financing[]> {
  const { data, error } = await db
    .from('company_financing')
    .select(FIN_COLS)
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .order('created_at')
  if (error) throw new Error(error.message)
  return (data ?? []).map(toFin)
}

export async function financingById(db: Db, companyId: string, id: string): Promise<Financing | null> {
  const { data } = await db
    .from('company_financing')
    .select(FIN_COLS)
    .eq('id', id)
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .maybeSingle()
  return data ? toFin(data) : null
}

export interface FinancingFile {
  id: string
  file_name: string
  size_bytes: number | null
  created_at: string
}

export interface FinancingSummary extends Financing, FinancingBalance {
  currency: string
  txs: (FinTx & { status: string })[]
  files: FinancingFile[]
}

export interface UnpinnedTx extends FinTx {
  suggestion: FinancingSuggestion | null
}

export interface FinancingData {
  items: FinancingSummary[]
  /** nierozliczone wpływy (i wydatki pasujące do pożyczkodawcy z rejestru), bez przelewów własnych */
  unpinned: UnpinnedTx[]
  totals: FinancingBalance
}

/** `vis`: operacje z rachunku ukrytego przed księgową liczą się do salda pożyczki, ale nie ma ich na listach. */
export async function loadFinancing(companyId: string, vis?: BankVisibility): Promise<FinancingData> {
  const db = createServiceRoleClient()
  const list = await financingList(db, companyId)
  const ids = list.map(f => f.id)

  const pinned: Row[] = []
  if (ids.length) {
    const { data, error } = await allRows(
      db
        .from('bank_transactions')
        .select(`${TX_COLS}, financing_id, bank_account_id`)
        .eq('company_id', companyId)
        .in('financing_id', ids)
        .order('booking_date', { ascending: true }),
    )
    if (error) throw new Error(error.message)
    pinned.push(...(data ?? []))
  }
  const files: Row[] = []
  if (ids.length) {
    const { data } = await db
      .from('company_financing_files')
      .select('id, financing_id, file_name, size_bytes, created_at')
      .in('financing_id', ids)
      .order('created_at')
    files.push(...(data ?? []))
  }

  const items: FinancingSummary[] = list.map(f => {
    const mine = pinned.filter(r => r.financing_id === f.id)
    const txs = mine.map(toTx)
    return {
      ...f,
      ...balanceOf(txs),
      currency: txs[0]?.currency ?? FIN_CURRENCY,
      txs: mine.filter(r => !vis || vis.sees(r.bank_account_id)).map(toTx),
      files: files
        .filter(x => x.financing_id === f.id)
        .map(x => ({
          id: x.id,
          file_name: x.file_name,
          size_bytes: x.size_bytes === null ? null : Number(x.size_bytes),
          created_at: x.created_at,
        })),
    }
  })

  // Nieprzypięte: wpływy bez rozliczenia + wydatki pasujące do kogoś z rejestru (spłaty)
  const { data: open, error: openErr } = await allRows(
    filterTxQuery(
      db
        .from('bank_transactions')
        .select(`${TX_COLS}, financing_id`)
        .eq('company_id', companyId)
        .eq('status', 'new')
        .is('financing_id', null)
        .or('transfer_kind.is.null,transfer_kind.eq.none')
        .order('booking_date', { ascending: false }),
      vis ?? NO_BANK_LIMITS,
    ),
  )
  if (openErr) throw new Error(openErr.message)
  const unpinned: UnpinnedTx[] = []
  for (const r of (open ?? []).map(toTx)) {
    if (r.matched_amount > 0.005) continue
    const suggestion = suggestFor(r, list)
    if (r.amount > 0 || (r.amount < 0 && suggestion?.financing_id)) unpinned.push({ ...r, suggestion })
  }

  const totals = items.reduce(
    (s, i) => ({
      received: s.received + i.received,
      repaid: s.repaid + i.repaid,
      outstanding: s.outstanding + i.outstanding,
    }),
    { received: 0, repaid: 0, outstanding: 0 },
  )
  return {
    items,
    unpinned,
    totals: {
      received: round2(totals.received),
      repaid: round2(totals.repaid),
      outstanding: round2(totals.outstanding),
    },
  }
}

/** Przypina operacje do wpisu (status 'matched' — znikają z „Do rozliczenia” w Wyciągach). */
export async function pinTxs(
  db: Db,
  companyId: string,
  financingId: string,
  txIds: string[],
  vis?: BankVisibility,
): Promise<number> {
  let n = 0
  for (let i = 0; i < txIds.length; i += 200) {
    const { data, error } = await db
      .from('bank_transactions')
      .select('id, amount, status, matched_amount, financing_id, bank_account_id')
      .eq('company_id', companyId)
      .in('id', txIds.slice(i, i + 200))
    if (error) throw new Error(error.message)
    const free = (data ?? []).filter(
      t =>
        t.financing_id !== financingId &&
        (!vis || vis.sees(t.bank_account_id)) &&
        t.status === 'new' &&
        Number(t.matched_amount ?? 0) <= 0.005,
    )
    if (!free.length) continue
    // Razem z blokadą wpisu: usunięcie pożyczki w tej samej chwili nie zostawi operacji przypiętych do kosza
    const saved = await txRpc<number>(
      'misk_financing_pin',
      { p_company: companyId, p_financing: financingId, p_txs: free.map(t => t.id) },
      db,
    )
    if (saved.error) throw new Error(saved.error.message)
    if (!saved.missing) {
      n += Number(saved.data)
      continue
    }
    for (const t of free) {
      // Warunek na status: przelew rozliczony w międzyczasie z fakturą albo podatkiem zostaje przy nich
      const { data: pinned, error: e } = await db
        .from('bank_transactions')
        .update({ financing_id: financingId, status: 'matched', matched_amount: Math.abs(Number(t.amount)) })
        .eq('id', t.id)
        .eq('company_id', companyId)
        .eq('status', 'new')
        .select('id')
      if (e) throw new Error(e.message)
      if (pinned?.length) n++
    }
  }
  return n
}

/** Usuwa wpis i odpina wszystkie jego operacje (jedna transakcja: misk_financing_delete). */
export async function deleteFinancing(db: Db, companyId: string, id: string) {
  const saved = await txRpc<number>('misk_financing_delete', { p_company: companyId, p_financing: id }, db)
  if (saved.error) throw new Error(saved.error.message)
  if (!saved.missing) return
  const { data: txs, error: readError } = await allRows(
    db.from('bank_transactions').select('id').eq('financing_id', id).eq('company_id', companyId).order('id'),
  )
  if (readError) throw new Error(readError.message)
  for (const t of txs ?? []) await unpinTx(db, companyId, t.id as string)
  const { error } = await db
    .from('company_financing')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('company_id', companyId)
  if (error) throw new Error(error.message)
}

/** Odpina operację — wraca do nierozliczonych. */
export async function unpinTx(db: Db, companyId: string, txId: string) {
  const { error } = await db
    .from('bank_transactions')
    .update({ financing_id: null, status: 'new', matched_amount: 0 })
    .eq('id', txId)
    .eq('company_id', companyId)
    .not('financing_id', 'is', null)
  if (error) throw new Error(error.message)
}

/**
 * Nowy wyciąg: operacje nierozliczone, które pewnie pasują do wpisu z rejestru (ta sama osoba / firma
 * i tytuł „pożyczka…”, „użyczenie…”, „zwrot użyczenia…”), przypinamy od razu. Zwraca liczbę przypiętych.
 */
export async function autoPinFinancing(
  companyId: string,
  txs: (FinTx & { status?: string; matched_amount?: number })[],
): Promise<number> {
  const open = txs.filter(t => (t.status ?? 'new') === 'new' && Number(t.matched_amount ?? 0) < 0.005)
  if (!open.length) return 0
  const db = createServiceRoleClient()
  let list: Financing[]
  try {
    list = await financingList(db, companyId)
  } catch (e) {
    if (isMissingFinancing((e as Error).message)) return 0
    throw e
  }
  if (!list.length) return 0
  const by = new Map<string, string[]>()
  for (const t of open) {
    const s = suggestFor(t, list)
    if (s?.financing_id && s.confident) by.set(s.financing_id, [...(by.get(s.financing_id) ?? []), t.id])
  }
  let n = 0
  for (const [id, ids] of by) n += await pinTxs(db, companyId, id, ids)
  for (const t of open) if ([...by.values()].some(ids => ids.includes(t.id))) t.status = 'matched'
  return n
}
