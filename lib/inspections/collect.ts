import type { SupabaseClient } from '@supabase/supabase-js'
import { purchaseInvoiceHref } from '@/lib/documents/flow-texts'
import { monthsIn, type LinkedRecord, type SourceKey, type SourceResult } from './core'
import { OBLIGATION_LABEL } from '@/lib/office/core'
import { SOCIAL_TAX_TYPES, SRC } from './texts'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Kontrola z urzędu – zbieranie dokumentów z programu za okres kontroli. Nic nie kopiujemy: każdy rekord to link
 * do miejsca, gdzie już jest (faktura, wyciąg, lista płac…). Brak tabeli albo kolumny w danej wersji (SK/UA)
 * = puste źródło, bez błędu. Plik identyczny w PL, SK i UA.
 */

type Row = Record<string, unknown>
type Supa = SupabaseClient

/** Na ekranie wystarczy kilkadziesiąt rekordów i liczba; paczka ZIP bierze do LIMIT_ALL. */
const LIMIT_SCREEN = 60
const LIMIT_ALL = 3000

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const docHref = (id: string) => `/client/documents?doc=${id}`
const name = (r: Row | null | undefined) =>
  r ? [str(r.first_name), str(r.last_name)].filter(Boolean).join(' ') || null : null

export interface CollectOptions {
  companyId: string
  from: string
  to: string
  sources: readonly SourceKey[]
  /** Paczka ZIP: wszystkie rekordy (do LIMIT_ALL), nie tylko pierwsze na ekran */
  all?: boolean
  /** Źródła, które ta osoba może widzieć (brak = wszystkie); pozostałe zwracają pustą listę. */
  allowed?: (k: SourceKey) => boolean
}

export type Collected = Partial<Record<SourceKey, SourceResult>>

/** Rekord z możliwym plikiem XML (faktura z KSeF, JPK) – do paczki ZIP. */
export interface ExportRecord extends LinkedRecord {
  xml?: { table: 'sales_invoices' | 'ksef_imported_invoices' | 'jpk_files'; id: string }
  /** Dokument z Moich dokumentów z plikiem */
  docId?: string | null
}

const DOC_COLS =
  'id, file_url, file_path, original_file_name, file_name, description, doc_date, created_at, amount, currency, counterparty'

function docRecord(d: Row): ExportRecord {
  return {
    id: String(d.id),
    label: str(d.description) ?? str(d.original_file_name) ?? str(d.file_name) ?? SRC.document,
    date: str(d.doc_date) ?? str(d.created_at)?.slice(0, 10) ?? null,
    href: docHref(String(d.id)),
    fileUrl: str(d.file_url),
    amount: num(d.amount),
    currency: str(d.currency),
    docId: String(d.id),
  }
}

/** Które dokumenty z Moich dokumentów brać do źródła. */
interface DocFilter {
  type?: string
  /** Dokumenty z oznaczeniem „Podatki” (pismo z US/ZUS), bez przelewów ZUS */
  taxAuthority?: boolean
}

/** Dokumenty z Moich dokumentów z okresu (data dokumentu albo – bez niej – data dodania). */
async function docsInPeriod(
  db: Supa,
  o: CollectOptions,
  f: DocFilter,
  limit: number,
): Promise<{ rows: Row[]; count: number }> {
  const dayAfter = new Date(Date.parse(`${o.to}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
  let q = db
    .from('documents')
    .select(DOC_COLS, { count: 'exact' })
    .eq('company_id', o.companyId)
    .is('superseded_at', null)
    .or(
      `and(doc_date.gte.${o.from},doc_date.lte.${o.to}),and(doc_date.is.null,created_at.gte.${o.from},created_at.lt.${dayAfter})`,
    )
  if (f.type) q = q.eq('document_type', f.type)
  if (f.taxAuthority) q = q.not('tax_authority', 'is', null).neq('document_type', 'zus_transfer')
  const { data, count, error } = await q.order('doc_date', { ascending: true, nullsFirst: false }).limit(limit)
  if (error) return { rows: [], count: 0 }
  return { rows: (data ?? []) as Row[], count: count ?? (data ?? []).length }
}

function result(records: ExportRecord[], count: number, listHref: string): SourceResult {
  return { count: Math.max(count, records.length), records, listHref }
}

type Loader = (db: Supa, o: CollectOptions, limit: number) => Promise<SourceResult>

const LOADERS: Record<SourceKey, Loader> = {
  sales: async (db, o, limit) => {
    const { data, count } = await db
      .from('sales_invoices')
      .select('id, number, issue_date, buyer_name, gross_total, currency, status, kind', { count: 'exact' })
      .eq('company_id', o.companyId)
      .gte('issue_date', o.from)
      .lte('issue_date', o.to)
      .not('status', 'in', '(draft,cancelled)')
      .order('issue_date')
      .limit(limit)
    const recs: ExportRecord[] = ((data ?? []) as Row[]).map(r => ({
      id: String(r.id),
      label: [str(r.number) ?? SRC.salesNoNumber, str(r.buyer_name)].filter(Boolean).join(' – '),
      date: str(r.issue_date),
      href: `/invoices/sales/${r.id}`,
      amount: num(r.gross_total),
      currency: str(r.currency),
      xml: { table: 'sales_invoices', id: String(r.id) },
    }))
    return result(recs, count ?? 0, '/invoices?tab=sales')
  },
  purchases: async (db, o, limit) => {
    const { data, count } = await db
      .from('ksef_imported_invoices')
      .select(
        'id, invoice_number, issue_date, seller_name, gross_amount, currency, document_id, ksef_number, photo_review_status',
        {
          count: 'exact',
        },
      )
      .eq('company_id', o.companyId)
      .eq('subject_type', 'Subject2')
      .gte('issue_date', o.from)
      .lte('issue_date', o.to)
      .or('review_status.is.null,review_status.neq.hidden')
      .order('issue_date')
      .limit(limit)
    // szkic ze zdjęcia (do zatwierdzenia) to jeszcze nie faktura w Zakupach
    const recs: ExportRecord[] = ((data ?? []) as Row[])
      .filter(r => r.photo_review_status !== 'pending')
      .map(r => ({
        id: String(r.id),
        label: [str(r.invoice_number) ?? SRC.purchaseNoNumber, str(r.seller_name)].filter(Boolean).join(' – '),
        date: str(r.issue_date),
        href: purchaseInvoiceHref(String(r.id)),
        amount: num(r.gross_amount),
        currency: str(r.currency),
        docId: str(r.document_id),
        xml: str(r.ksef_number) ? { table: 'ksef_imported_invoices', id: String(r.id) } : undefined,
      }))
    return result(recs, count ?? 0, '/invoices?tab=purchases')
  },
  bank: async (db, o, limit) => {
    const [imp, docs] = await Promise.all([
      db
        .from('bank_imports')
        .select('id, file_name, account_number, date_from, date_to, total_count')
        .eq('company_id', o.companyId)
        .lte('date_from', o.to)
        .gte('date_to', o.from)
        .order('date_from')
        .limit(limit),
      docsInPeriod(db, o, { type: 'bank_statement' }, limit),
    ])
    const recs: ExportRecord[] = [
      ...docs.rows.map(docRecord),
      ...((imp.data ?? []) as Row[]).map(r => ({
        id: String(r.id),
        label: SRC.bankImport(str(r.file_name), str(r.account_number), num(r.total_count)),
        date: str(r.date_from),
        href: '/invoices/bank',
      })),
    ]
    return result(recs, recs.length + Math.max(0, docs.count - docs.rows.length), '/invoices/bank')
  },
  cash: async (db, o, limit) => {
    const [cash, docs] = await Promise.all([
      db
        .from('company_cash_entries')
        .select('id, kind, entry_date, amount, description', { count: 'exact' })
        .eq('company_id', o.companyId)
        .is('deleted_at', null)
        .gte('entry_date', o.from)
        .lte('entry_date', o.to)
        .order('entry_date')
        .limit(limit),
      docsInPeriod(db, o, { type: 'cash_report' }, limit),
    ])
    const recs: ExportRecord[] = [
      ...docs.rows.map(docRecord),
      ...((cash.data ?? []) as Row[]).map(r => ({
        id: String(r.id),
        label: [SRC.cashKind(str(r.kind)), str(r.description)].filter(Boolean).join(' – '),
        date: str(r.entry_date),
        href: '/invoices/bank/kasa',
        amount: num(r.amount),
      })),
    ]
    return result(recs, (cash.count ?? 0) + docs.count, '/invoices/bank/kasa')
  },
  fiscal: async (db, o, limit) => {
    const { data, count } = await db
      .from('cash_register_reports')
      .select('id, report_type, report_number, date_from, date_to, gross_total, document_id', { count: 'exact' })
      .eq('company_id', o.companyId)
      .lte('date_from', o.to)
      .gte('date_to', o.from)
      .order('date_from')
      .limit(limit)
    const recs: ExportRecord[] = ((data ?? []) as Row[]).map(r => ({
      id: String(r.id),
      label: SRC.fiscal(str(r.report_type), str(r.report_number)),
      date: str(r.date_to),
      href: r.document_id ? docHref(String(r.document_id)) : '/invoices?tab=sales',
      amount: num(r.gross_total),
      docId: str(r.document_id),
    }))
    return result(recs, count ?? 0, '/invoices?tab=sales')
  },
  ledger: async (db, o) => {
    const dayAfter = new Date(Date.parse(`${o.to}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
    const [kpir, gl] = await Promise.all([
      db
        .from('kpir_entries')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', o.companyId)
        .gte('entry_date', o.from)
        .lt('entry_date', dayAfter),
      db
        .from('gl_entries')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', o.companyId)
        .gte('doc_date', o.from)
        .lt('doc_date', dayAfter),
    ])
    const k = kpir.count ?? 0
    const g = gl.count ?? 0
    const recs: ExportRecord[] = []
    if (k) recs.push({ id: 'kpir', label: SRC.kpir(k), date: null, href: '/ksiegi' })
    if (g) recs.push({ id: 'gl', label: SRC.gl(g), date: null, href: '/ksiegowosc' })
    return result(recs, recs.length, k || !g ? '/ksiegi' : '/ksiegowosc')
  },
  vat: async (db, o, limit) => {
    const months = new Set(monthsIn(o.from, o.to))
    const years = [...new Set([...months].map(m => Number(m.slice(0, 4))))]
    const { data } = await db
      .from('jpk_files')
      .select('id, variant, year, month, purpose, created_at')
      .eq('company_id', o.companyId)
      .in('year', years)
      .order('year')
      .order('month')
      .order('created_at')
      .limit(limit)
    const recs: ExportRecord[] = ((data ?? []) as Row[])
      .filter(r => months.has(`${r.year}-${String(r.month).padStart(2, '0')}`))
      .map(r => ({
        id: String(r.id),
        label: SRC.jpk(str(r.variant), Number(r.month), Number(r.year), Number(r.purpose) === 2),
        date: str(r.created_at)?.slice(0, 10) ?? null,
        href: '/invoices/vat',
        xml: { table: 'jpk_files', id: String(r.id) },
      }))
    return result(recs, recs.length, '/invoices/vat')
  },
  taxes: async (db, o, limit) => {
    const months = monthsIn(o.from, o.to)
    const [obl, docs] = await Promise.all([
      db
        .from('tax_obligations')
        .select('id, month, tax_type, amount, due_date, status', { count: 'exact' })
        .eq('company_id', o.companyId)
        .in('month', months)
        .not('tax_type', 'in', `(${SOCIAL_TAX_TYPES.join(',')})`)
        .order('month')
        .limit(limit),
      docsInPeriod(db, o, { taxAuthority: true }, limit),
    ])
    const recs: ExportRecord[] = [
      ...((obl.data ?? []) as Row[]).map(r => ({
        id: String(r.id),
        label: SRC.obligation(OBLIGATION_LABEL[String(r.tax_type)] ?? str(r.tax_type), str(r.month), str(r.status)),
        date: str(r.due_date),
        href: '/client/taxes',
        amount: num(r.amount),
      })),
      ...docs.rows.map(docRecord),
    ]
    return result(recs, (obl.count ?? 0) + docs.count, '/client/taxes')
  },
  zus: async (db, o, limit) => {
    const months = monthsIn(o.from, o.to)
    const [decl, obl, docs] = await Promise.all([
      db
        .from('zus_declarations')
        .select('id, declaration_type, period_year, period_month, total_contributions, status')
        .eq('company_id', o.companyId)
        .gte('period_year', Number(o.from.slice(0, 4)))
        .lte('period_year', Number(o.to.slice(0, 4)))
        .limit(limit),
      db
        .from('tax_obligations')
        .select('id, month, tax_type, amount, due_date, status')
        .eq('company_id', o.companyId)
        .in('month', months)
        .in('tax_type', SOCIAL_TAX_TYPES)
        .order('month')
        .limit(limit),
      docsInPeriod(db, o, { type: 'zus_transfer' }, limit),
    ])
    const ms = new Set(months)
    const recs: ExportRecord[] = [
      ...((decl.data ?? []) as Row[])
        .filter(r => ms.has(`${r.period_year}-${String(r.period_month).padStart(2, '0')}`))
        .map(r => ({
          id: String(r.id),
          label: SRC.zusDecl(str(r.declaration_type), Number(r.period_month), Number(r.period_year)),
          date: null,
          href: '/hr/payroll',
          amount: num(r.total_contributions),
        })),
      ...((obl.data ?? []) as Row[]).map(r => ({
        id: String(r.id),
        label: SRC.obligation(OBLIGATION_LABEL[String(r.tax_type)] ?? str(r.tax_type), str(r.month), str(r.status)),
        date: str(r.due_date),
        href: '/client/taxes',
        amount: num(r.amount),
      })),
      ...docs.rows.map(docRecord),
    ]
    return result(recs, recs.length + Math.max(0, docs.count - docs.rows.length), '/client/taxes')
  },
  contracts: async (db, o, limit) => {
    const { data } = await allRows(
      db
        .from('company_contracts')
        .select('id, title, counterparty_name, contract_number, contract_date, valid_from, valid_to, amount')
        .eq('company_id', o.companyId)
        .order('contract_date'),
    )
    const recs: ExportRecord[] = ((data ?? []) as Row[])
      .filter(r => {
        const start = str(r.valid_from) ?? str(r.contract_date)
        const end = str(r.valid_to)
        return (!start || start <= o.to) && (!end || end >= o.from)
      })
      .slice(0, limit)
      .map(r => ({
        id: String(r.id),
        label:
          [str(r.title), str(r.counterparty_name), str(r.contract_number)].filter(Boolean).join(' – ') || SRC.contract,
        date: str(r.contract_date) ?? str(r.valid_from),
        href: '/client/contracts',
        amount: num(r.amount),
      }))
    return result(recs, recs.length, '/client/contracts')
  },
  assets: async (db, o, limit) => {
    const { data } = await allRows(
      db
        .from('fixed_assets')
        .select('id, name, inventory_number, acquisition_date, liquidation_date, initial_value')
        .eq('company_id', o.companyId)
        .lte('acquisition_date', o.to)
        .order('acquisition_date'),
    )
    const recs: ExportRecord[] = ((data ?? []) as Row[])
      .filter(r => !str(r.liquidation_date) || String(r.liquidation_date) >= o.from)
      .slice(0, limit)
      .map(r => ({
        id: String(r.id),
        label: [str(r.inventory_number), str(r.name)].filter(Boolean).join(' – ') || SRC.asset,
        date: str(r.acquisition_date),
        href: '/ksiegi/srodki-trwale',
        amount: num(r.initial_value),
      }))
    return result(recs, recs.length, '/ksiegi/srodki-trwale')
  },
  payroll: async (db, o, limit) => {
    const { data, count } = await db
      .from('payroll_lists')
      .select('id, name, pay_period_start, pay_period_end, payment_date, total_gross', { count: 'exact' })
      .eq('company_id', o.companyId)
      .lte('pay_period_start', o.to)
      .gte('pay_period_end', o.from)
      .order('pay_period_start')
      .limit(limit)
    const recs: ExportRecord[] = ((data ?? []) as Row[]).map(r => ({
      id: String(r.id),
      label: str(r.name) ?? SRC.payroll(str(r.pay_period_start)),
      date: str(r.payment_date) ?? str(r.pay_period_end),
      href: '/hr/payroll',
      amount: num(r.total_gross),
    }))
    return result(recs, count ?? 0, '/hr/payroll')
  },
  employment: async (db, o, limit) => {
    const [ec, reg] = await Promise.all([
      db
        .from('employment_contracts')
        .select(
          'id, contract_number, contract_type, start_date, end_date, employees:employee_id (first_name, last_name)',
        )
        .eq('company_id', o.companyId)
        .lte('start_date', o.to)
        .or(`end_date.is.null,end_date.gte.${o.from}`)
        .order('start_date')
        .limit(limit),
      db
        .from('hr_contract_register')
        .select(
          'id, number, template_name, doc_type, status, start_date, end_date, attendance_workers:worker_id (first_name, last_name)',
        )
        .eq('company_id', o.companyId)
        .lte('start_date', o.to)
        .or(`end_date.is.null,end_date.gte.${o.from}`)
        .order('start_date')
        .limit(limit),
    ])
    const recs: ExportRecord[] = [
      ...((ec.data ?? []) as Row[]).map(r => ({
        id: String(r.id),
        label:
          [name(r.employees as Row), str(r.contract_type), str(r.contract_number)].filter(Boolean).join(' – ') ||
          SRC.contract,
        date: str(r.start_date),
        href: '/hr/contracts',
      })),
      ...((reg.data ?? []) as Row[]).map(r => ({
        id: String(r.id),
        label:
          [name(r.attendance_workers as Row), str(r.template_name) ?? str(r.doc_type), str(r.number)]
            .filter(Boolean)
            .join(' – ') || SRC.contract,
        date: str(r.start_date),
        href: '/hr/contracts',
      })),
    ]
    return result(recs, recs.length, '/hr/contracts')
  },
  attendance: async (db, o, limit) => {
    const { data } = await db
      .from('attendance_months')
      .select('id, period, employer_name')
      .eq('company_id', o.companyId)
      .in('period', monthsIn(o.from, o.to))
      .order('period')
      .limit(limit)
    const recs: ExportRecord[] = ((data ?? []) as Row[]).map(r => ({
      id: String(r.id),
      label: SRC.attendance(str(r.period)),
      date: null,
      href: '/hr/attendance',
    }))
    return result(recs, recs.length, '/hr/attendance')
  },
  hr_docs: async (db, o, limit) =>
    hrDocs(db, o, limit, ['training', 'medical', 'height_work', 'psychotech', 'sanitary', 'certificate', 'license']),
  foreigners: async (db, o, limit) => hrDocs(db, o, limit, ['work_permit', 'residence_card', 'passport']),
}

async function hrDocs(db: Supa, o: CollectOptions, limit: number, kinds: string[]): Promise<SourceResult> {
  const { data } = await db
    .from('attendance_worker_documents')
    .select(
      'id, name, title, kind, issued_on, valid_until, created_at, attendance_workers:worker_id (first_name, last_name)',
    )
    .eq('company_id', o.companyId)
    .in('kind', kinds)
    .is('replaced_by', null)
    .or(`valid_until.is.null,valid_until.gte.${o.from}`)
    .order('issued_on', { ascending: true, nullsFirst: false })
    .limit(limit)
  const recs: ExportRecord[] = ((data ?? []) as Row[])
    .filter(r => (str(r.issued_on) ?? str(r.created_at)?.slice(0, 10) ?? '') <= o.to)
    .map(r => ({
      id: String(r.id),
      label:
        [name(r.attendance_workers as Row), str(r.title) ?? str(r.name)].filter(Boolean).join(' – ') || SRC.document,
      date: str(r.issued_on),
      href: '/hr/dokumentacja',
    }))
  return result(recs, recs.length, '/hr/dokumentacja')
}

/** Rekordy wszystkich źródeł z listy (równolegle). Błąd jednego źródła = puste źródło. */
export async function collectSources(db: Supa, o: CollectOptions): Promise<Collected> {
  const limit = o.all ? LIMIT_ALL : LIMIT_SCREEN
  const keys = [...new Set(o.sources)]
  const out: Collected = {}
  await Promise.all(
    keys.map(async k => {
      if (o.allowed && !o.allowed(k)) {
        out[k] = { count: 0, records: [], listHref: '/client/documents' }
        return
      }
      try {
        out[k] = await LOADERS[k](db, o, limit)
      } catch (e) {
        console.error('[kontrole] źródło', k, (e as Error).message)
        out[k] = { count: 0, records: [], listHref: '/client/documents' }
      }
    }),
  )
  return out
}

/** Dokumenty z Moich dokumentów dołączone ręcznie (tylko tej firmy). */
export async function loadManualDocs(db: Supa, companyId: string, ids: string[]): Promise<Map<string, ExportRecord>> {
  const out = new Map<string, ExportRecord>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db
      .from('documents')
      .select(DOC_COLS)
      .eq('company_id', companyId)
      .in('id', ids.slice(i, i + 200))
    for (const d of (data ?? []) as Row[]) out.set(String(d.id), docRecord(d))
  }
  return out
}
