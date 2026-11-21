import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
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

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_ROWS = 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Supa = ReturnType<typeof createServiceRoleClient>

const chunks = <T,>(list: T[], size = 200): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/**
 * POST /api/invoicing/import — import danych z innego programu (Fakturownia, fakturowo.pl…).
 * body: { company_id, dataset: 'invoices'|'contractors'|'products', items: [...], dry_run?, batch_id?, source_format?, file_name? }
 * dry_run=true: tylko sprawdza, co jest nowe, a co już jest w aplikacji (KSeF, wystawione, wcześniejszy import).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Niepoprawne żądanie' }, { status: 400 })
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const items: unknown[] = Array.isArray(body.items) ? body.items : []
  if (!items.length) return NextResponse.json({ error: 'Brak danych do importu' }, { status: 400 })
  if (items.length > MAX_ROWS) return NextResponse.json({ error: `Maksymalnie ${MAX_ROWS} pozycji w jednym żądaniu` }, { status: 400 })
  const dryRun = body.dry_run === true
  const batchId = typeof body.batch_id === 'string' && UUID.test(body.batch_id) ? body.batch_id : randomUUID()
  const fileName = typeof body.file_name === 'string' ? body.file_name.slice(0, 200) : null
  const format = ['jpk_fa', 'jpk_v7', 'csv', 'xlsx'].includes(body.source_format) ? body.source_format : 'csv'
  const supabase = createServiceRoleClient()
  const ctx = { supabase, companyId: companyId!, userId: g.user.id, dryRun, batchId, fileName, format }

  try {
    if (body.dataset === 'invoices') return NextResponse.json(await importInvoices(ctx, items))
    if (body.dataset === 'contractors') return NextResponse.json(await importContractors(ctx, items))
    if (body.dataset === 'products') return NextResponse.json(await importProducts(ctx, items))
    return NextResponse.json({ error: 'Nieznany rodzaj danych' }, { status: 400 })
  } catch (e) {
    return dbError(e instanceof Error ? e.message : String(e))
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
}

async function importInvoices(ctx: Ctx, raw: unknown[]): Promise<Result> {
  const { ok, invalid } = sanitizeList(raw, invoiceSchema, (r, i) => String((r as { number?: unknown })?.number ?? `pozycja ${i + 1}`))
  const { supabase, companyId } = ctx
  const numbers = [...new Set(ok.map(i => i.number))]
  const known = new Map<string, string>() // klucz numeru → gdzie już jest
  const archived = new Set<string>() // numer|data w archiwum
  for (const part of chunks(numbers)) {
    const [a, s, k] = await Promise.all([
      supabase.from('archived_invoices').select('number, issue_date').eq('company_id', companyId).eq('kind', 'sale').in('number', part),
      supabase.from('sales_invoices').select('number').eq('company_id', companyId).in('number', part),
      supabase.from('ksef_imported_invoices').select('invoice_number').eq('company_id', companyId).eq('subject_type', 'Subject1').in('invoice_number', part),
    ])
    for (const r of [a, s, k]) if (r.error) throw new Error(r.error.message)
    for (const r of a.data ?? []) archived.add(`${invoiceKey(r.number)}|${r.issue_date}`)
    for (const r of s.data ?? []) if (r.number) known.set(invoiceKey(r.number), 'wystawiona w aplikacji')
    for (const r of k.data ?? []) if (r.invoice_number) known.set(invoiceKey(r.invoice_number), 'już pobrana z KSeF')
  }
  const duplicates: Invalid[] = []
  const seen = new Set<string>()
  const fresh = ok.filter(inv => {
    const key = invoiceKey(inv.number)
    const full = `${key}|${inv.issue_date}`
    const where = known.get(key) ?? (archived.has(full) ? 'zaimportowana wcześniej' : seen.has(full) ? 'powtórzona w pliku' : null)
    if (where) {
      duplicates.push({ ref: inv.number, reason: where })
      return false
    }
    seen.add(full)
    return true
  })
  if (!ctx.dryRun) {
    for (const part of chunks(fresh, 500)) {
      const { error } = await supabase.from('archived_invoices').upsert(
        part.map(inv => ({
          ...inv,
          company_id: companyId,
          kind: 'sale',
          source_format: ctx.format,
          file_name: ctx.fileName,
          batch_id: ctx.batchId,
          created_by: ctx.userId,
        })),
        { onConflict: 'company_id,kind,number,issue_date', ignoreDuplicates: true },
      )
      if (error) throw new Error(error.message)
    }
  }
  return { batch_id: ctx.batchId, dry_run: ctx.dryRun, total: raw.length, added: fresh.length, updated: 0, duplicates, invalid }
}

async function importContractors(ctx: Ctx, raw: unknown[]): Promise<Result> {
  const { ok, invalid } = sanitizeList(raw, contractorSchema, (r, i) => String((r as { name?: unknown })?.name ?? `pozycja ${i + 1}`))
  const { supabase, companyId } = ctx
  const { data: existing, error } = await supabase
    .from('invoice_contractors')
    .select('id, name, nip, address, postal_code, city, email, phone, tax_id')
    .eq('company_id', companyId)
    .limit(20000)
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
  return { batch_id: ctx.batchId, dry_run: ctx.dryRun, total: raw.length, added: fresh.length, updated: patches.length, duplicates, invalid }
}

async function importProducts(ctx: Ctx, raw: unknown[]): Promise<Result> {
  const { ok, invalid } = sanitizeList(raw, productSchema, (r, i) => String((r as { name?: unknown })?.name ?? `pozycja ${i + 1}`))
  const { supabase, companyId } = ctx
  const { data: existing, error } = await supabase.from('invoice_products').select('name').eq('company_id', companyId).limit(20000)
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
          vat_rate: p.vat_rate ?? '23',
          currency: p.currency,
          pkwiu: p.pkwiu,
        })),
      )
      if (e) throw new Error(e.message)
    }
  }
  return { batch_id: ctx.batchId, dry_run: ctx.dryRun, total: raw.length, added: fresh.length, updated: 0, duplicates, invalid }
}

/** DELETE /api/invoicing/import?company_id=…&batch_id=… — cofnięcie importu faktur archiwalnych i kontrahentów. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const batchId = sp.get('batch_id') ?? ''
  if (!UUID.test(batchId)) return NextResponse.json({ error: 'Brak identyfikatora importu' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const [a, c] = await Promise.all([
    supabase.from('archived_invoices').delete({ count: 'exact' }).eq('company_id', companyId!).eq('batch_id', batchId),
    supabase.from('invoice_contractors').delete({ count: 'exact' }).eq('company_id', companyId!).eq('batch_id', batchId),
  ])
  if (a.error) return dbError(a.error.message)
  if (c.error) return dbError(c.error.message)
  return NextResponse.json({ invoices: a.count ?? 0, contractors: c.count ?? 0 })
}
