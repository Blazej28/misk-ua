import crypto from 'crypto'
import { unverifiedBlock } from '@/lib/company-verify/server'
import { brandedFrom, companyEmailHtml } from '@/lib/email/brand-layout'
import { sendEmail } from '@/lib/email/send'
import { synthetic } from '@/lib/gl/chart'
import { loadAccounts, loadLines } from '@/lib/gl/ledger'
import { settlementItems, type SettlementItem } from '@/lib/gl/settlements'
import { companyAddress, contractFonts, safeFileName } from '@/lib/hr/contracts/pdf-fonts'
import { todayWarsaw } from '@/lib/hr/contract-period'
import { loadContractors } from '@/lib/invoicing/contractors-list'
import { companyTemplates } from '@/lib/invoicing/invoice-email'
import { canUseStamp, downloadStampImage, loadStamp } from '@/lib/stamps/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { round2 } from '@/lib/utils'
import {
  compareBalance,
  isTradeAccount,
  partyBalances,
  replyEmail,
  requestEmail,
  theirNet,
  type BalanceSource,
  type PartyBalance,
  type TheirSide,
} from './core'
import { invoiceLines, type InvoiceDoc, type InvoicePayment } from './invoice-lines'
import { balancePdf, type BalanceLetter } from './pdf'

type Db = ReturnType<typeof createServiceRoleClient>
type Row = Record<string, unknown>
const BUCKET = 'invoice-attachments'
const COLUMNS =
  'id, direction, number, on_date, party_key, party_name, party_nip, party_address, email, receivable, payable, source, status, their_net, note, sent_at, sent_count, answered_at, verified_by_name, created_at'

/** Błąd, który ma zobaczyć użytkownik. */
export class BalanceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}

export interface ConfirmationRow {
  id: string
  direction: 'out' | 'in'
  number: string
  on_date: string
  party_key: string
  party_name: string
  party_nip: string | null
  party_address: string | null
  email: string | null
  receivable: number
  payable: number
  source: BalanceSource
  status: 'sent' | 'printed' | 'agreed' | 'disagreed'
  their_net: number | null
  note: string | null
  sent_at: string | null
  sent_count: number
  answered_at: string | null
  verified_by_name: string
  created_at: string
}

const must = <T>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}
const num = (v: unknown) => Number(v ?? 0) || 0
const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

/** Rozrachunki z faktur i zapłat, gdy firma nie prowadzi pełnych ksiąg. */
async function fromInvoices(db: Db, companyId: string, date: string) {
  const [sales, imported, salePays, buyPays] = await Promise.all([
    allRows<Row>(
      db
        .from('sales_invoices')
        .select(
          'id, number, issue_date, due_date, buyer_nip, buyer_name, gross_total, gross_pln, currency, exchange_rate, corrected_number, ksef_number, paid_amount, payment_status, paid_at',
        )
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .lte('issue_date', date),
    ),
    allRows<Row>(
      db
        .from('ksef_imported_invoices')
        .select(
          'id, subject_type, invoice_number, ksef_number, issue_date, due_date, seller_nip, seller_name, buyer_nip, buyer_name, gross_amount, gross_pln, currency, exchange_rate, paid_amount, payment_status, paid_at',
        )
        .eq('company_id', companyId)
        .not('review_status', 'in', '(hidden,rejected)')
        .is('private_status', null)
        .lte('issue_date', date),
    ),
    allRows<Row>(
      db
        .from('sales_invoice_payments')
        .select('id, invoice_id, ksef_invoice_id, amount, payment_date, method, note, kind')
        .eq('company_id', companyId),
    ),
    allRows<Row>(
      db
        .from('purchase_invoice_payments')
        .select('id, ksef_invoice_id, amount, payment_date')
        .eq('company_id', companyId),
    ),
  ])
  // Nieudany odczyt to nie „brak faktur”: potwierdzilibyśmy fałszywe saldo
  const [s, k, sp, bp] = [must(sales), must(imported), must(salePays), must(buyPays)]
  // Faktura wystawiona w aplikacji wraca z KSeF jako pobrana – liczy się raz
  const own = new Set(s.map(r => r.ksef_number).filter(Boolean))
  const docs: InvoiceDoc[] = []
  const rate = new Map<string, number>()
  let foreign = 0
  const add = (
    r: Row,
    side: InvoiceDoc['side'],
    gross: number,
    d: Pick<InvoiceDoc, 'number' | 'nip' | 'name' | 'corrects'>,
  ) => {
    let factor = 1
    if ((str(r.currency) ?? 'UAH') !== 'UAH') {
      foreign++
      if (!num(r.exchange_rate) || !gross) return
      factor = num(r.gross_pln) / gross
    }
    rate.set(String(r.id), factor)
    docs.push({
      ...d,
      id: String(r.id),
      side,
      date: String(r.issue_date),
      due: str(r.due_date),
      gross: round2(gross * factor),
      paidAmount: round2(num(r.paid_amount) * factor),
      paid: r.payment_status === 'paid',
      paidAt: str(r.paid_at),
    })
  }
  for (const r of s)
    add(r, 'sale', num(r.gross_total), {
      number: str(r.number) ?? 'bez numeru',
      nip: str(r.buyer_nip),
      name: str(r.buyer_name),
      corrects: str(r.corrected_number),
    })
  for (const r of k) {
    const sale = r.subject_type === 'Subject1'
    if (sale && r.ksef_number && own.has(r.ksef_number)) continue
    add(r, sale ? 'sale' : 'purchase', num(r.gross_amount), {
      number: str(r.invoice_number) ?? 'bez numeru',
      nip: str(sale ? r.buyer_nip : r.seller_nip),
      name: str(sale ? r.buyer_name : r.seller_name),
    })
  }
  const payments: InvoicePayment[] = [...sp, ...bp].flatMap(p => {
    const docId = String(p.invoice_id ?? p.ksef_invoice_id ?? '')
    const factor = rate.get(docId)
    if (factor === undefined) return []
    return {
      docId,
      date: String(p.payment_date),
      amount: round2(num(p.amount) * factor),
      method: str(p.method),
      note: str(p.note),
      kind: str(p.kind),
    }
  })
  const { lines, undated } = invoiceLines(docs, payments)
  return { items: settlementItems(lines, date, { all: true }), undated, foreign }
}

export interface Balances {
  source: BalanceSource
  parties: PartyBalance[]
  /** zapisy w buforze (niezaksięgowane), których saldo nie obejmuje */
  buffered: number
  undated: number
  foreign: number
}

/** Salda wszystkich kontrahentów na dzień: z ksiąg (gdy są zapisy w tym roku), inaczej z faktur i zapłat. */
export async function loadBalances(companyId: string, date: string, buffer: boolean): Promise<Balances> {
  const db = createServiceRoleClient()
  const year = Number(date.slice(0, 4))
  const [{ accounts }, contractors] = await Promise.all([loadAccounts(companyId), loadContractors(db, companyId)])
  const contacts = new Map(
    contractors.map(c => [c.key, { email: c.email, address: [c.address, c.city].filter(Boolean).join(' ') || null }]),
  )
  const lines = accounts.length ? await loadLines(companyId, year, { includeBuffer: true, to: date }) : []
  if (lines.length) {
    const settlement = new Set(accounts.filter(a => a.settlement).map(a => a.number))
    const trade = lines.filter(
      l =>
        isTradeAccount(l.account_number) &&
        (settlement.has(l.account_number) || settlement.has(synthetic(l.account_number))),
    )
    const posted = trade.filter(l => l.status === 'posted')
    const items = settlementItems(buffer ? trade : posted, date, { all: true })
    return {
      source: 'ksiegi',
      parties: partyBalances(items, contacts),
      buffered: buffer ? 0 : new Set(trade.filter(l => l.status !== 'posted').map(l => l.entry_id)).size,
      undated: 0,
      foreign: 0,
    }
  }
  const r = await fromInvoices(db, companyId, date)
  return {
    source: 'faktury',
    parties: partyBalances(r.items, contacts),
    buffered: 0,
    undated: r.undated,
    foreign: r.foreign,
  }
}

const toRow = (r: Row): ConfirmationRow =>
  ({
    ...r,
    receivable: num(r.receivable),
    payable: num(r.payable),
    their_net: r.their_net == null ? null : num(r.their_net),
  }) as unknown as ConfirmationRow

export async function listConfirmations(companyId: string): Promise<ConfirmationRow[]> {
  const r = await allRows<Row>(
    createServiceRoleClient()
      .from('balance_confirmations')
      .select(COLUMNS)
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .order('id'),
  )
  return must(r).map(toRow)
}

export async function loadConfirmation(companyId: string, id: string): Promise<Row | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  return must(
    await createServiceRoleClient()
      .from('balance_confirmations')
      .select('*')
      .eq('id', id)
      .eq('company_id', companyId)
      .maybeSingle(),
  ) as Row | null
}

export interface Actor {
  id: string
  name: string
  preview: boolean
}

/** Wiersz z kolejnym numerem w roku (PS/2026/001, OPS/2026/001). Dwie osoby naraz: druga dostaje następny numer. */
async function insertRow(db: Db, companyId: string, row: Row): Promise<Row> {
  const year = todayWarsaw().slice(0, 4)
  const prefix = `${row.direction === 'out' ? 'PS' : 'OPS'}/${year}/`
  for (let i = 0; i < 6; i++) {
    const last = must(
      await db
        .from('balance_confirmations')
        .select('number')
        .eq('company_id', companyId)
        .like('number', `${prefix}%`)
        .order('created_at', { ascending: false })
        .limit(200),
    ) as { number: string }[]
    const next = Math.max(0, ...last.map(x => Number(x.number.slice(prefix.length)) || 0)) + 1
    const { data, error } = await db
      .from('balance_confirmations')
      .insert({ ...row, company_id: companyId, number: `${prefix}${String(next).padStart(3, '0')}` })
      .select('*')
      .single()
    if (!error) return data as Row
    if (error.code !== '23505') throw new Error(error.message)
    if (/out_uidx/.test(error.message))
      throw new BalanceError('To potwierdzenie właśnie się wysyła albo już jest w rejestrze. Odśwież stronę.', 409)
  }
  throw new BalanceError('Nie udało się nadać numeru pisma. Spróbuj ponownie.', 409)
}

async function pickStamp(db: Db, companyId: string, stampId: string | null, actor: Actor) {
  if (!stampId) return null
  const s = await loadStamp(db, stampId)
  if (!s || s.company_id !== companyId || actor.preview || !canUseStamp(s, actor.id))
    throw new BalanceError('Nie masz dostępu do tej pieczątki.', 403)
  return s
}

export async function letterPdf(db: Db, row: Row): Promise<Uint8Array> {
  const company = must(
    await db.from('companies').select('*').eq('id', String(row.company_id)).maybeSingle(),
  ) as Row | null
  const stamp = row.stamp_id ? await loadStamp(db, String(row.stamp_id)) : null
  const png = stamp?.storage_path ? await downloadStampImage(db, stamp.storage_path) : null
  const letter: BalanceLetter = {
    direction: row.direction as 'out' | 'in',
    number: String(row.number),
    from: {
      name: String(company?.name ?? ''),
      nip: str(company?.nip),
      address: company ? companyAddress(company) || null : null,
    },
    to: { name: String(row.party_name), nip: str(row.party_nip), address: str(row.party_address) },
    place: str(company?.city) ?? '',
    date: todayWarsaw(new Date(String(row.direction === 'out' ? (row.sent_at ?? row.created_at) : row.created_at))),
    onDate: String(row.on_date),
    receivable: num(row.receivable),
    payable: num(row.payable),
    items: (row.items ?? []) as SettlementItem[],
    source: row.source as BalanceSource,
    theirNet: row.their_net == null ? null : num(row.their_net),
    agreed: row.status === 'agreed',
    note: row.direction === 'in' ? str(row.note) : null,
    verifiedBy: String(row.verified_by_name),
    stampPng: png && stamp ? { bytes: png, widthMm: Number(stamp.width_mm) || 40 } : null,
  }
  return balancePdf(letter, await contractFonts())
}

/** PDF pisma: zapisany plik, a gdy go nie ma – ten sam dokument odtworzony z migawki salda. */
export async function readLetter(db: Db, row: Row): Promise<Uint8Array> {
  if (row.file_path) {
    const { data } = await db.storage.from(BUCKET).download(String(row.file_path))
    if (data) return new Uint8Array(await data.arrayBuffer())
  }
  return letterPdf(db, row)
}

export const letterFileName = (row: Row) =>
  `${row.direction === 'out' ? 'Potwierdzenie_salda' : 'Odpowiedz_saldo'}_${safeFileName(String(row.number))}_${safeFileName(String(row.party_name)).slice(0, 40)}.pdf`

/** Zapisuje plik i użycie pieczątki. Nieudany zapis pliku nie przerywa: pismo da się odtworzyć z migawki. */
async function storeLetter(db: Db, row: Row, bytes: Uint8Array, actor: Actor) {
  const path = `${row.company_id}/salda/${String(row.on_date).slice(0, 4)}/${row.id}-${Date.now()}.pdf`
  try {
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf' })
    if (error) throw new Error(error.message)
    must(await db.from('balance_confirmations').update({ file_path: path }).eq('id', String(row.id)).select('id'))
  } catch (e) {
    console.error('[salda] zapis pliku:', (e as Error).message)
  }
  if (!row.stamp_id) return
  const { error } = await db.from('company_stamp_uses').insert({
    company_id: row.company_id,
    user_id: actor.id,
    stamp_ids: [row.stamp_id],
    source_kind: 'balance_confirmation',
    source_id: row.id,
    source_name: `Potwierdzenie salda ${row.number}`,
    result_kind: 'balance_confirmation',
    result_id: row.id,
    file_name: letterFileName(row),
    file_sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  })
  if (error) console.error('[salda] historia pieczątek:', error.message)
}

async function mailLetter(
  companyId: string,
  row: Row,
  bytes: Uint8Array,
  mail: { subject: string; body: string },
  company: string,
): Promise<string | null> {
  const blocked = await unverifiedBlock(companyId, 'send')
  if (blocked) return blocked
  const { replyTo } = await companyTemplates(companyId)
  const r = await sendEmail({
    from: company ? brandedFrom(company) : undefined,
    to: [String(row.email)],
    replyTo,
    subject: mail.subject,
    text: mail.body,
    html: companyEmailHtml(company, mail.body),
    attachments: [{ filename: letterFileName(row), content: Buffer.from(bytes).toString('base64') }],
  })
  return 'error' in r ? r.error : null
}

const companyName = async (db: Db, id: string) =>
  String((must(await db.from('companies').select('name').eq('id', id).maybeSingle()) as Row | null)?.name ?? '')

export interface SendInput {
  date: string
  buffer: boolean
  partyKey: string
  email: string | null
  address: string | null
  channel: 'email' | 'print'
  stampId: string | null
}

/** Prośba o potwierdzenie salda do jednego kontrahenta. Saldo liczy serwer, nie przeglądarka. */
export async function sendRequest(companyId: string, input: SendInput, actor: Actor): Promise<ConfirmationRow> {
  const db = createServiceRoleClient()
  const stamp = await pickStamp(db, companyId, input.stampId, actor)
  const b = await loadBalances(companyId, input.date, input.buffer)
  const p = b.parties.find(x => x.partyKey === input.partyKey)
  if (!p) throw new BalanceError('Nie ma takiego kontrahenta na ten dzień. Odśwież stronę.', 404)
  const old = must(
    await db
      .from('balance_confirmations')
      .select('*')
      .eq('company_id', companyId)
      .eq('direction', 'out')
      .eq('party_key', p.partyKey)
      .eq('on_date', input.date)
      .maybeSingle(),
  ) as Row | null
  if (old && (old.status === 'agreed' || old.status === 'disagreed'))
    throw new BalanceError(`${p.name}: odpowiedź na pismo ${old.number} jest już zapisana.`, 409)
  if (input.channel === 'email' && old?.sent_at && Date.now() - Date.parse(String(old.sent_at)) < 60_000)
    throw new BalanceError(`${p.name}: pismo zostało wysłane przed chwilą.`, 409)
  const now = new Date().toISOString()
  const snapshot: Row = {
    party_name: p.name,
    party_nip: p.nip,
    party_address: input.address,
    email: input.email,
    receivable: p.receivable,
    payable: p.payable,
    items: p.items,
    source: b.source,
    stamp_id: stamp?.id ?? null,
    file_path: null,
    verified_by_name: actor.name,
    updated_at: now,
  }
  const row = old
    ? { ...old, ...snapshot, created_at: old.created_at }
    : await insertRow(db, companyId, {
        ...snapshot,
        direction: 'out',
        on_date: input.date,
        party_key: p.partyKey,
        status: 'printed',
        created_by: actor.id,
      })
  row.sent_at = now
  const undoNew = async () => {
    if (!old) await db.from('balance_confirmations').delete().eq('id', String(row.id)).eq('company_id', companyId)
  }
  let bytes: Uint8Array
  try {
    bytes = await letterPdf(db, row)
    if (input.channel === 'email') {
      const company = await companyName(db, companyId)
      const mail = requestEmail({ company, onDate: input.date, net: p.net, number: String(row.number) })
      const err = await mailLetter(companyId, row, bytes, mail, company)
      if (err) throw new BalanceError(`${p.name}: ${err}`, 502)
    }
  } catch (e) {
    await undoNew()
    throw e
  }
  const saved = must(
    await db
      .from('balance_confirmations')
      .update({
        ...snapshot,
        // wydruk po wcześniejszym mailu nie zmienia „wysłano” na „wydrukowano”
        status: input.channel === 'email' || old?.status === 'sent' ? 'sent' : 'printed',
        sent_at: now,
        sent_count: num(old?.sent_count) + 1,
      })
      .eq('id', String(row.id))
      .eq('company_id', companyId)
      .select('*')
      .single(),
  ) as Row
  await storeLetter(db, saved, bytes, actor)
  return toRow(saved)
}

export interface ReplyInput {
  date: string
  buffer: boolean
  partyKey: string | null
  partyName: string
  partyNip: string | null
  side: TheirSide
  amount: number
  email: string | null
  address: string | null
  note: string | null
  stampId: string | null
  send: boolean
}

/** Odpowiedź na prośbę kontrahenta: porównanie z naszym saldem, pismo z pieczątką weryfikacji i wpis w rejestrze. */
export async function replyToRequest(companyId: string, input: ReplyInput, actor: Actor) {
  const db = createServiceRoleClient()
  const stamp = await pickStamp(db, companyId, input.stampId, actor)
  const b = await loadBalances(companyId, input.date, input.buffer)
  const p = input.partyKey ? b.parties.find(x => x.partyKey === input.partyKey) : null
  if (input.partyKey && !p) throw new BalanceError('Nie ma takiego kontrahenta na ten dzień. Odśwież stronę.', 404)
  const net = p?.net ?? 0
  const theirs = theirNet(input.side, input.amount)
  const { agreed } = compareBalance(net, theirs)
  const row = await insertRow(db, companyId, {
    direction: 'in',
    on_date: input.date,
    party_key: p?.partyKey ?? (input.partyNip ? `nip:${input.partyNip}` : `name:${input.partyName.toLowerCase()}`),
    party_name: p?.name ?? input.partyName,
    party_nip: p?.nip ?? input.partyNip,
    party_address: input.address,
    email: input.email,
    receivable: p?.receivable ?? 0,
    payable: p?.payable ?? 0,
    items: p?.items ?? [],
    source: b.source,
    status: agreed ? 'agreed' : 'disagreed',
    their_net: theirs,
    note: input.note,
    stamp_id: stamp?.id ?? null,
    answered_at: todayWarsaw(),
    verified_by_name: actor.name,
    created_by: actor.id,
  })
  const bytes = await letterPdf(db, row)
  await storeLetter(db, row, bytes, actor)
  let emailError: string | null = null
  if (input.send && input.email) {
    const company = await companyName(db, companyId)
    const mail = replyEmail({ company, onDate: input.date, net, number: String(row.number), agreed })
    emailError = await mailLetter(companyId, row, bytes, mail, company)
    if (!emailError) {
      const now = new Date().toISOString()
      must(
        await db
          .from('balance_confirmations')
          .update({ sent_at: now, sent_count: 1 })
          .eq('id', String(row.id))
          .select('id'),
      )
      row.sent_at = now
    }
  }
  return { row: toRow(row), emailError }
}

/** Zapisuje, co odpowiedział kontrahent na naszą prośbę (albo cofa zapis: `status: 'open'`). */
export async function saveAnswer(
  companyId: string,
  id: string,
  a: { status: 'agreed' | 'disagreed' | 'open'; theirNet: number | null; note: string | null; date: string },
): Promise<ConfirmationRow> {
  const db = createServiceRoleClient()
  const row = await loadConfirmation(companyId, id)
  if (!row || row.direction !== 'out') throw new BalanceError('Nie ma takiego pisma.', 404)
  const saved = must(
    await db
      .from('balance_confirmations')
      .update({
        status: a.status === 'open' ? (row.email ? 'sent' : 'printed') : a.status,
        their_net: a.status === 'agreed' ? round2(num(row.receivable) - num(row.payable)) : a.theirNet,
        note: a.note,
        answered_at: a.status === 'open' ? null : a.date,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('company_id', companyId)
      .select(COLUMNS)
      .single(),
  ) as Row
  return toRow(saved)
}

export async function deleteConfirmation(companyId: string, id: string) {
  // Plik zostaje w magazynie: wpis można przywrócić przyciskiem „Cofnij”
  must(
    await createServiceRoleClient()
      .from('balance_confirmations')
      .delete()
      .eq('id', id)
      .eq('company_id', companyId)
      .select('id'),
  )
}
