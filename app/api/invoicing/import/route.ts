import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { paymentStatusFor, recalcPayments } from '@/lib/invoicing/payments'
import {
  contractorKey,
  contractorPatch,
  contractorSchema,
  invoiceKey,
  invoiceSchema,
  productKey,
  productSchema,
  sanitizeList,
  type Invalid,
} from '@/lib/import/sanitize'
import { round2 } from '@/lib/utils'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_ROWS = 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Supa = ReturnType<typeof createServiceRoleClient>

const chunks = <T>(list: T[], size = 200): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/**
 * POST /api/invoicing/import — import danych z innego programu (Fakturownia, fakturowo.pl…).
 * body: { company_id, dataset: 'invoices'|'contractors'|'products', items: [...], dry_run?, batch_id?, source_format?, file_name? }
 * check_numbering=true (ostatnia paczka): po zapisie kontrola ciągłości numeracji faktur sprzedaży.
 * dry_run=true: tylko sprawdza, co jest nowe, a co już jest w aplikacji (KSeF, wystawione, wcześniejszy import).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Niepoprawne żądanie' }, { status: 400 })
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const items: unknown[] = Array.isArray(body.items) ? body.items : []
  if (!items.length) return NextResponse.json({ error: 'Brak danych do importu' }, { status: 400 })
  if (items.length > MAX_ROWS)
    return NextResponse.json({ error: `Maksymalnie ${MAX_ROWS} pozycji w jednym żądaniu` }, { status: 400 })
  const dryRun = body.dry_run === true
  const batchId = typeof body.batch_id === 'string' && UUID.test(body.batch_id) ? body.batch_id : randomUUID()
  const fileName = typeof body.file_name === 'string' ? body.file_name.slice(0, 200) : null
  const format = ['jpk_fa', 'jpk_v7', 'csv', 'xlsx', 'pdf', 'ksef_xml'].includes(body.source_format)
    ? body.source_format
    : 'csv'
  const supabase = createServiceRoleClient()
  const ctx = { supabase, companyId: companyId!, userId: g.user.id, dryRun, batchId, fileName, format }

  try {
    if (body.dataset === 'invoices') {
      const result = await importInvoices(ctx, items)
      // Korekty in minus z innego programu zmniejszają kwotę do zapłaty faktur pierwotnych (każda paczka – korekta może być w innej)
      if (!dryRun) {
        const { settleSalesCorrections } = await import('@/lib/invoicing/sales-corrections')
        await settleSalesCorrections(companyId!).catch(e =>
          console.error('[import] korekty sprzedaży:', (e as Error).message),
        )
      }
      // Po imporcie faktur (ostatnia paczka z pliku): kontrola ciągłości numeracji z powiadomieniem właściciela i księgowej
      if (!dryRun && body.check_numbering === true) {
        const { runNumberingCheckQuietly } = await import('@/lib/invoicing/numbering-check-server')
        const { missingCount } = await import('@/lib/invoicing/numbering-check')
        const check = await runNumberingCheckQuietly({ companyId: companyId!, trigger: 'import', actorId: g.user.id })
        if (check)
          return NextResponse.json({
            ...result,
            numbering: {
              gaps: missingCount(check),
              duplicates: check.duplicates.length,
              possible: check.possible.length,
            },
          })
      }
      return NextResponse.json(result)
    }
    if (body.dataset === 'contractors') return NextResponse.json(await importContractors(ctx, items))
    if (body.dataset === 'products') return NextResponse.json(await importProducts(ctx, items))
    return NextResponse.json({ error: 'Nieznany rodzaj danych' }, { status: 400 })
  } catch (e) {
    return dbError(e instanceof Error ? safeErrorText(e.message) : String(e))
  }
}

interface Ctx {
  supabase: Supa
  companyId: string
  userId: string
  dryRun: boolean
  batchId: string
  fileName: string | null
  format: string
}

interface Result {
  batch_id: string
  dry_run: boolean
  total: number
  added: number
  updated: number
  duplicates: Invalid[]
  invalid: Invalid[]
  /** Faktury: ile wpłat dopisano (także do faktur już pobranych z KSeF) */
  payments?: number
  /** Faktury: ile kaucji ustawiono i na jaką łączną kwotę */
  retentions?: number
  retention_total?: number
  /** Faktury z KSeF / archiwum, którym uzupełniono zapłatę lub kaucję */
  completed?: Invalid[]
}

type Inv = ReturnType<typeof sanitizeList<import('@/lib/import/sanitize').ImportInvoice>>['ok'][number]

/** Płatność z faktury gotowa do zapisu: zapłacono (max brutto), kaucja (max reszta). Korekty bez płatności. */
function paymentOf(inv: Inv) {
  const p = inv.payment
  if (!p || inv.gross_amount <= 0) return null
  const paid = round2(Math.min(p.paid_amount, inv.gross_amount))
  const retention = round2(Math.min(p.retention_amount, Math.max(0, inv.gross_amount - paid)))
  return { paid, retention, date: p.payment_date ?? inv.due_date ?? inv.issue_date, method: p.method ?? 'transfer' }
}

async function importInvoices(ctx: Ctx, raw: unknown[]): Promise<Result> {
  const { ok, invalid } = sanitizeList(raw, invoiceSchema, (r, i) =>
    String((r as { number?: unknown })?.number ?? `pozycja ${i + 1}`),
  )
  const { supabase, companyId } = ctx
  const numbers = [...new Set(ok.map(i => i.number))]
  const ksefNumbers = [...new Set(ok.map(i => i.ksef_number).filter((v): v is string => !!v))]
  const inApp = new Set<string>()
  type KsefRow = {
    id: string
    invoice_number: string | null
    ksef_number: string | null
    gross_amount: number | null
    paid_amount: number | null
    retention_amount: number | null
  }
  const ksefByKey = new Map<string, KsefRow>()
  type ArchRow = { id: string; number: string; issue_date: string; payment_status: string | null }
  const archived = new Map<string, ArchRow>() // numer|data
  const ksefCols = 'id, invoice_number, ksef_number, gross_amount, paid_amount, retention_amount'
  for (const part of chunks(numbers)) {
    const [a, s, k] = await Promise.all([
      allRows(
        supabase
          .from('archived_invoices')
          .select('id, number, issue_date, payment_status')
          .eq('company_id', companyId)
          .eq('kind', 'sale')
          .in('number', part),
      ),
      allRows(supabase.from('sales_invoices').select('number').eq('company_id', companyId).in('number', part)),
      allRows(
        supabase
          .from('ksef_imported_invoices')
          .select(ksefCols)
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject1')
          .in('invoice_number', part),
      ),
    ])
    for (const r of [a, s, k]) if (r.error) throw new Error(r.error.message)
    for (const r of (a.data ?? []) as ArchRow[]) archived.set(`${invoiceKey(r.number)}|${r.issue_date}`, r)
    for (const r of s.data ?? []) if (r.number) inApp.add(invoiceKey(r.number))
    for (const r of (k.data ?? []) as KsefRow[]) if (r.invoice_number) ksefByKey.set(invoiceKey(r.invoice_number), r)
  }
  for (const part of chunks(ksefNumbers)) {
    const { data, error } = await allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(ksefCols)
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .in('ksef_number', part),
    )
    if (error) throw new Error(error.message)
    for (const r of (data ?? []) as KsefRow[]) if (r.ksef_number) ksefByKey.set(`ksef:${r.ksef_number}`, r)
  }

  const duplicates: Invalid[] = []
  const completed: Invalid[] = []
  const seen = new Set<string>()
  const fresh: Inv[] = []
  const paymentRows: Record<string, unknown>[] = []
  const ksefUpdates: Array<{ id: string; patch: Record<string, unknown> }> = []
  const archUpdates: Array<{ id: string; inv: Inv }> = []
  let retentions = 0
  let retentionTotal = 0
  const payRow = (col: string, id: string, p: NonNullable<ReturnType<typeof paymentOf>>, number: string) => ({
    company_id: companyId,
    [col]: id,
    amount: p.paid,
    payment_date: p.date,
    method: p.method,
    kind: 'payment',
    note: `Z poprzedniego programu (${ctx.fileName ?? 'import'})`.slice(0, 500),
    source: 'import',
    import_batch_id: ctx.batchId,
    created_by: ctx.userId,
    _ref: number,
  })

  for (const inv of ok) {
    const key = invoiceKey(inv.number)
    const full = `${key}|${inv.issue_date}`
    if (inApp.has(key)) {
      duplicates.push({ ref: inv.number, reason: 'wystawiona w aplikacji' })
      continue
    }
    const p = paymentOf(inv)
    const ks = ksefByKey.get(key) ?? (inv.ksef_number ? ksefByKey.get(`ksef:${inv.ksef_number}`) : undefined)
    if (ks) {
      // Faktura jest już z KSeF: nie dublujemy, tylko uzupełniamy zapłatę i kaucję, jeśli ich brak
      const what: string[] = []
      const patch: Record<string, unknown> = {}
      const gross = Number(ks.gross_amount ?? inv.gross_amount)
      if (p && p.paid > 0 && Number(ks.paid_amount ?? 0) === 0) {
        paymentRows.push(payRow('ksef_invoice_id', ks.id, p, inv.number))
        Object.assign(patch, {
          paid_amount: p.paid,
          payment_status: paymentStatusFor(gross, p.paid),
          paid_at: paymentStatusFor(gross, p.paid) === 'paid' ? p.date : null,
        })
        what.push('zapłata')
      }
      if (p && p.retention > 0 && Number(ks.retention_amount ?? 0) === 0) {
        Object.assign(patch, { retention_amount: p.retention, import_batch_id: ctx.batchId })
        retentions++
        retentionTotal += p.retention
        what.push('kaucja')
      }
      if (what.length) {
        ksefUpdates.push({ id: ks.id, patch })
        completed.push({ ref: inv.number, reason: `z KSeF, uzupełniono: ${what.join(' i ')}` })
      } else duplicates.push({ ref: inv.number, reason: 'już pobrana z KSeF' })
      continue
    }
    const arch = archived.get(full)
    if (arch) {
      if (p && arch.payment_status === null) {
        archUpdates.push({ id: arch.id, inv })
        paymentRows.push(payRow('archived_invoice_id', arch.id, p, inv.number))
        if (p.retention > 0) {
          retentions++
          retentionTotal += p.retention
        }
        completed.push({ ref: inv.number, reason: 'w archiwum, uzupełniono zapłatę' })
      } else duplicates.push({ ref: inv.number, reason: 'zaimportowana wcześniej' })
      continue
    }
    if (seen.has(full)) {
      duplicates.push({ ref: inv.number, reason: 'powtórzona w pliku' })
      continue
    }
    seen.add(full)
    fresh.push(inv)
    if (p && p.retention > 0) {
      retentions++
      retentionTotal += p.retention
    }
  }
  const newPayments = fresh.filter(i => (paymentOf(i)?.paid ?? 0) > 0).length

  if (!ctx.dryRun) {
    const statusCols = (inv: Inv) => {
      const p = paymentOf(inv)
      // Zawsze te same kolumny: w jednym zapytaniu wiele wierszy, a brak kolumny w wierszu to NULL
      if (!p)
        return {
          paid_amount: 0,
          payment_status: inv.payment && inv.gross_amount > 0 ? 'unpaid' : null,
          paid_at: null,
          retention_amount: 0,
        }
      const st = paymentStatusFor(inv.gross_amount, p.paid)
      return {
        paid_amount: p.paid,
        payment_status: st,
        paid_at: st === 'paid' ? p.date : null,
        retention_amount: p.retention,
      }
    }
    for (const part of chunks(fresh, 300)) {
      const { data, error } = await supabase
        .from('archived_invoices')
        .upsert(
          part.map(({ payment: _p, ...inv }) => ({
            ...inv,
            ...statusCols({ ...inv, payment: _p } as Inv),
            company_id: companyId,
            kind: 'sale',
            source_format: ctx.format,
            file_name: ctx.fileName,
            batch_id: ctx.batchId,
            created_by: ctx.userId,
          })),
          { onConflict: 'company_id,kind,number,issue_date', ignoreDuplicates: true },
        )
        .select('id, number, issue_date')
      if (error) throw new Error(error.message)
      const ids = new Map((data ?? []).map(r => [`${invoiceKey(r.number)}|${r.issue_date}`, r.id as string]))
      for (const inv of part) {
        const p = paymentOf(inv)
        const id = ids.get(`${invoiceKey(inv.number)}|${inv.issue_date}`)
        if (p && p.paid > 0 && id) paymentRows.push(payRow('archived_invoice_id', id, p, inv.number))
      }
    }
    for (const u of archUpdates) {
      const { error } = await supabase
        .from('archived_invoices')
        .update(statusCols(u.inv))
        .eq('id', u.id)
        .eq('company_id', companyId)
      if (error) throw new Error(error.message)
    }
    const rows = paymentRows.filter(r => Number(r.amount) > 0).map(({ _ref: _r, ...r }) => r)
    for (const part of chunks(rows, 500)) {
      const { error } = await supabase.from('sales_invoice_payments').insert(part)
      if (error) throw new Error(error.message)
    }
    for (const part of chunks(ksefUpdates, 10)) {
      const res = await Promise.all(
        part.map(u =>
          supabase.from('ksef_imported_invoices').update(u.patch).eq('id', u.id).eq('company_id', companyId),
        ),
      )
      for (const r of res) if (r.error) throw new Error(r.error.message)
    }
  }
  return {
    batch_id: ctx.batchId,
    dry_run: ctx.dryRun,
    total: raw.length,
    added: fresh.length,
    updated: completed.length,
    duplicates,
    invalid,
    payments: newPayments + paymentRows.length,
    retentions,
    retention_total: round2(retentionTotal),
    completed,
  }
}

async function importContractors(ctx: Ctx, raw: unknown[]): Promise<Result> {
  const { ok, invalid } = sanitizeList(raw, contractorSchema, (r, i) =>
    String((r as { name?: unknown })?.name ?? `pozycja ${i + 1}`),
  )
  const { supabase, companyId } = ctx
  const { data: existing, error } = await allRows(
    supabase
      .from('invoice_contractors')
      .select('id, name, nip, address, postal_code, city, email, phone, tax_id')
      .eq('company_id', companyId),
  )
  if (error) throw new Error(error.message)
  const byKey = new Map((existing ?? []).map(c => [contractorKey(c), c]))
  const duplicates: Invalid[] = []
  const fresh: typeof ok = []
  const patches: Array<{ id: string; patch: Record<string, unknown> }> = []
  for (const c of ok) {
    const key = contractorKey(c)
    const ex = byKey.get(key)
    if (ex) {
      const patch = contractorPatch(ex, c)
      if (Object.keys(patch).length) {
        patches.push({ id: ex.id, patch })
        Object.assign(ex, patch)
      } else duplicates.push({ ref: c.name, reason: 'już jest na liście kontrahentów' })
      continue
    }
    byKey.set(key, { id: '', ...c })
    fresh.push(c)
  }
  if (!ctx.dryRun) {
    for (const part of chunks(fresh, 500)) {
      const { error: e } = await supabase
        .from('invoice_contractors')
        .insert(part.map(c => ({ ...c, company_id: companyId, source: 'import', batch_id: ctx.batchId })))
      if (e) throw new Error(e.message)
    }
    for (const p of patches) {
      const { error: e } = await supabase
        .from('invoice_contractors')
        .update({ ...p.patch, updated_at: new Date().toISOString() })
        .eq('id', p.id)
        .eq('company_id', companyId)
      if (e) throw new Error(e.message)
    }
  }
  return {
    batch_id: ctx.batchId,
    dry_run: ctx.dryRun,
    total: raw.length,
    added: fresh.length,
    updated: patches.length,
    duplicates,
    invalid,
  }
}

async function importProducts(ctx: Ctx, raw: unknown[]): Promise<Result> {
  const { ok, invalid } = sanitizeList(raw, productSchema, (r, i) =>
    String((r as { name?: unknown })?.name ?? `pozycja ${i + 1}`),
  )
  const { supabase, companyId } = ctx
  const { data: existing, error } = await allRows(
    supabase.from('invoice_products').select('name').eq('company_id', companyId),
  )
  if (error) throw new Error(error.message)
  const names = new Set((existing ?? []).map(p => productKey(p.name)))
  const duplicates: Invalid[] = []
  const fresh = ok.filter(p => {
    const key = productKey(p.name)
    if (names.has(key)) {
      duplicates.push({ ref: p.name, reason: 'już jest na liście produktów' })
      return false
    }
    names.add(key)
    return true
  })
  if (!ctx.dryRun) {
    for (const part of chunks(fresh, 500)) {
      const { error: e } = await supabase.from('invoice_products').insert(
        part.map(p => ({
          company_id: companyId,
          name: p.name,
          kind: p.kind,
          unit: p.unit ?? 'szt.',
          net_price: p.net_price ?? 0,
          vat_rate: p.vat_rate ?? DEFAULT_VAT,
          currency: p.currency,
          pkwiu: p.pkwiu,
        })),
      )
      if (e) throw new Error(e.message)
    }
  }
  return {
    batch_id: ctx.batchId,
    dry_run: ctx.dryRun,
    total: raw.length,
    added: fresh.length,
    updated: 0,
    duplicates,
    invalid,
  }
}

/** DELETE /api/invoicing/import?company_id=…&batch_id=… — cofnięcie importu faktur archiwalnych i kontrahentów. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const batchId = sp.get('batch_id') ?? ''
  if (!UUID.test(batchId)) return NextResponse.json({ error: 'Brak identyfikatora importu' }, { status: 400 })
  const supabase = createServiceRoleClient()
  // Wpłaty i kaucje, które import dopisał do faktur z KSeF
  const { data: touched } = await supabase
    .from('sales_invoice_payments')
    .select('ksef_invoice_id')
    .eq('company_id', companyId!)
    .eq('import_batch_id', batchId)
    .not('ksef_invoice_id', 'is', null)
  const { data: withRetention } = await supabase
    .from('ksef_imported_invoices')
    .select('id')
    .eq('company_id', companyId!)
    .eq('import_batch_id', batchId)
  const p = await supabase
    .from('sales_invoice_payments')
    .delete()
    .eq('company_id', companyId!)
    .eq('import_batch_id', batchId)
  if (p.error) return dbError(p.error.message)
  if (withRetention?.length) {
    const r = await supabase
      .from('ksef_imported_invoices')
      .update({ retention_amount: 0, import_batch_id: null })
      .eq('company_id', companyId!)
      .eq('import_batch_id', batchId)
    if (r.error) return dbError(r.error.message)
  }
  const ksefIds = new Set([
    ...(touched ?? []).map(t => t.ksef_invoice_id as string),
    ...(withRetention ?? []).map(t => t.id as string),
  ])
  for (const id of ksefIds) await recalcPayments({ source: 'ksef', id }).catch(() => null)
  const [a, c] = await Promise.all([
    supabase.from('archived_invoices').delete({ count: 'exact' }).eq('company_id', companyId!).eq('batch_id', batchId),
    supabase
      .from('invoice_contractors')
      .delete({ count: 'exact' })
      .eq('company_id', companyId!)
      .eq('batch_id', batchId),
  ])
  if (a.error) return dbError(a.error.message)
  if (c.error) return dbError(c.error.message)
  return NextResponse.json({ invoices: a.count ?? 0, contractors: c.count ?? 0 })
}
