import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  accountId,
  checkAccount,
  computeTransfers,
  detectOwnAccounts,
  type AccountCheck,
  type AccountKind,
  type OwnAccount,
  type TxTransferState,
} from './accounts'

/**
 * Rachunki firmy w bazie: rachunek z wgranego wyciągu dodaje się sam, rachunki widoczne w operacjach
 * jako „ta sama firma” (np. rachunek VAT) są dopisywane, a przelewy między rachunkami oznaczane i parowane.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export interface AccountRow {
  id: string
  company_id: string
  name: string | null
  account_number: string
  bank_name: string | null
  currency: string
  is_default: boolean
  kind: AccountKind
  source: 'manual' | 'statement' | 'detected' | 'open_banking'
  status: 'active' | 'rejected'
  online_banking_url: string | null
  created_at: string
}

/** Czy baza ma już kolumny z migracji 025 (bez nich import działa jak dotąd). */
const missing025 = (msg: string | undefined) =>
  !!msg && /kind|source|status|transfer_kind|counter_account_id|paired_tx_id|schema cache|does not exist/i.test(msg)

export async function companyAccounts(supabase: Db, companyId: string): Promise<AccountRow[]> {
  const { data } = await readChecked(
    supabase.from('company_bank_accounts').select('*').eq('company_id', companyId).order('created_at'),
  )
  return ((data ?? []) as AccountRow[]).map(a => ({
    ...a,
    kind: a.kind ?? (a.is_default ? 'main' : 'additional'),
    source: a.source ?? 'manual',
    status: a.status ?? 'active',
  }))
}

export interface StatementAccount {
  id: string | null
  check: AccountCheck
  /** rachunek dopisany do firmy przy tym wyciągu (pokazujemy „Dodano nowy rachunek”) */
  created: AccountRow | null
  /** rachunek był wcześniej oznaczony jako „nie należy do firmy” */
  rejected: boolean
}

/**
 * Rachunek, którego dotyczy wyciąg: znany rachunek firmy po numerze, a gdy go nie ma — nowy rachunek
 * (pierwszy w firmie zostaje głównym). Numer z błędną sumą kontrolną nie zakłada rachunku.
 */
export async function ensureStatementAccount(
  supabase: Db,
  companyId: string,
  raw: string | null,
): Promise<StatementAccount> {
  const check = checkAccount(raw)
  if (!check.number) return { id: null, check, created: null, rejected: false }
  const accounts = await companyAccounts(supabase, companyId)
  const hit = accounts.find(a => accountId(a.account_number) === check.number)
  if (hit) {
    if (hit.status === 'rejected') {
      // Wgrano wyciąg z tego rachunku, więc jednak należy do firmy
      await supabase
        .from('company_bank_accounts')
        .update({ status: 'active', updated_at: new Date().toISOString() })
        .eq('id', hit.id)
    }
    return { id: hit.id, check, created: null, rejected: false }
  }
  if (!check.valid) return { id: null, check, created: null, rejected: false }
  const active = accounts.filter(a => a.status === 'active')
  const isFirst = !active.some(a => a.kind === 'main')
  const { data, error } = await supabase
    .from('company_bank_accounts')
    .insert({
      company_id: companyId,
      account_number: check.number,
      bank_name: check.bank,
      currency: 'UAH',
      is_default: isFirst,
      kind: isFirst ? 'main' : 'additional',
      source: 'statement',
    })
    .select('*')
    .single()
  if (error) {
    if (missing025(error.message)) return { id: null, check, created: null, rejected: false }
    throw new Error(error.message)
  }
  return { id: data.id, check, created: data as AccountRow, rejected: false }
}

const TX_COLS =
  'id, bank_account_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, matched_amount, transfer_kind, transfer_manual, counter_account_id, paired_tx_id, bank_ref, import_id'

export async function loadTxs(supabase: Db, companyId: string): Promise<TxTransferState[]> {
  const out: TxTransferState[] = []
  const PAGE = 1000
  // Następna strona = id większe od ostatniego: przy OFFSET baza sortowała całą historię firmy przy każdej stronie
  let after: string | null = null
  for (let from = 0; from < 50000; from += PAGE) {
    let q = supabase.from('bank_transactions').select(TX_COLS).eq('company_id', companyId)
    if (after) q = q.gt('id', after)
    const { data, error }: { data: (TxTransferState & { id: string })[] | null; error: { message: string } | null } =
      await q.order('id').limit(PAGE)
    if (error) throw new Error(error.message)
    for (const r of data ?? [])
      out.push({
        ...r,
        amount: Number(r.amount),
        matched_amount: Number(r.matched_amount ?? 0),
        transfer_manual: !!r.transfer_manual,
      })
    after = data?.at(-1)?.id ?? null
    if (!after || (data ?? []).length < PAGE) break
  }
  return out
}

/**
 * Pełne odświeżenie dla firmy: dopisuje wykryte rachunki firmy, potem oznacza i paruje przelewy własne.
 * Zapisuje tylko zmienione operacje. Bez migracji 025 nic nie robi.
 */
export async function syncCompanyAccounts(companyId: string): Promise<{
  detected: AccountRow[]
  changed: number
  skipped?: boolean
  /** wczytane operacje, tylko gdy żadnej nie zmieniono (czyli nadal zgodne z bazą) */
  txs?: TxTransferState[]
}> {
  const supabase = createServiceRoleClient()
  let txs: TxTransferState[]
  try {
    txs = await loadTxs(supabase, companyId)
  } catch (e) {
    if (missing025((e as Error).message)) return { detected: [], changed: 0, skipped: true }
    throw e
  }
  let accounts = await companyAccounts(supabase, companyId)

  const { data: company } = await readChecked(
    supabase.from('companies').select('name').eq('id', companyId).maybeSingle(),
  )
  const known = new Set(accounts.map(a => accountId(a.account_number)))
  const found = detectOwnAccounts(txs, company?.name ?? null, known)
  const detected: AccountRow[] = []
  for (const f of found) {
    const { data, error } = await supabase
      .from('company_bank_accounts')
      .insert({
        company_id: companyId,
        account_number: f.number,
        name: f.name,
        bank_name: checkAccount(f.number).bank,
        currency: 'UAH',
        is_default: false,
        kind: f.kind,
        source: 'detected',
      })
      .select('*')
      .single()
    if (!error && data) detected.push(data as AccountRow)
  }
  if (detected.length) accounts = [...accounts, ...detected]

  const own: OwnAccount[] = accounts
    .filter(a => a.status === 'active')
    .map(a => ({ id: a.id, account_number: a.account_number, kind: a.kind }))
  const updates = computeTransfers(txs, own)
  for (let i = 0; i < updates.length; i += 200) {
    const chunk = updates.slice(i, i + 200)
    await Promise.all(
      chunk.map(u =>
        supabase
          .from('bank_transactions')
          .update({
            transfer_kind: u.transfer_kind,
            counter_account_id: u.counter_account_id,
            paired_tx_id: u.paired_tx_id,
          })
          .eq('id', u.id)
          .eq('company_id', companyId),
      ),
    )
  }
  return { detected, changed: updates.length, ...(updates.length ? {} : { txs }) }
}

/** Rachunek z faktur (główny/domyślny): usunięcie, odrzucenie albo zmiana rodzaju zrobiłaby głównym inny (S1-N01). */
export const isMainAccount = (row: { is_default?: boolean | null; kind?: string | null }) =>
  !!row.is_default || row.kind === 'main'
export const MAIN_ACCOUNT_DENIED =
  'Rachunek główny na fakturach zmienia albo usuwa właściciel albo administrator firmy.'

/** Ustawia rodzaj rachunku. Główny może być tylko jeden: dotychczasowy główny staje się dodatkowym. */
export async function setAccountKind(supabase: Db, account: { id: string; company_id: string }, kind: AccountKind) {
  const now = new Date().toISOString()
  if (kind === 'main') {
    await supabase
      .from('company_bank_accounts')
      .update({ kind: 'additional', is_default: false, updated_at: now })
      .eq('company_id', account.company_id)
      .eq('kind', 'main')
      .neq('id', account.id)
    await supabase
      .from('company_bank_accounts')
      .update({ is_default: false })
      .eq('company_id', account.company_id)
      .neq('id', account.id)
  }
  const { error } = await supabase
    .from('company_bank_accounts')
    .update({ kind, is_default: kind === 'main', status: 'active', updated_at: now })
    .eq('id', account.id)
  if (error) throw new Error(error.message)
}
