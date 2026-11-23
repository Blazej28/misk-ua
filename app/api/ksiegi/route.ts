import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { buildKpirBook, isMissingTable, DEFAULT_PIT_SETTINGS } from '@/lib/kpir/book'
import { computePitYear } from '@/lib/kpir/settlement'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_SQL = 'Najpierw uruchom skrypt SQL 041-ksiegi-pit.sql w Supabase (tabele ksiąg nie istnieją).'

function yearOf(v: unknown) {
  const y = Number(v)
  return Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : null
}

/**
 * GET /api/ksiegi?company_id&year
 * Księga (KPiR albo ewidencja przychodów), sumy miesięcy, ustawienia PIT i zaliczki narastająco.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = yearOf(sp.get('year') ?? new Date().getFullYear())
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!year) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  try {
    const book = await buildKpirBook(companyId!, year)
    const pit = computePitYear(book)
    return NextResponse.json({ ...book, pit, canEdit: isAccountantFor(g.access) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

const SETTINGS_FIELDS = [
  'zus_variant', 'zus_sickness', 'zus_base_override', 'zus_accident_rate', 'zus_deduct', 'settlement_period', 'income_share',
  'loss_deduction', 'ryczalt_default_rate', 'kasowy_pit', 'inventory_start', 'inventory_end', 'owner_first_name',
  'owner_last_name', 'owner_birth_date', 'tax_office_code',
] as const

const AMOUNT_FIELDS = ['k7', 'k8', 'k10', 'k11', 'k12', 'k13', 'k15', 'k16'] as const

function cleanAmount(v: unknown): number {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/**
 * POST { company_id, year, action, ... }
 * - settings: { settings: {...} } ustawienia PIT na rok
 * - add_entry: { entry: {...} } zapis ręczny w KPiR / ewidencji
 * - delete_entry: { id }
 * - override: { source_key, excluded?, ryczalt_rate? } wyłączenie zapisu albo stawka ryczałtu
 * - add_inventory: { inventory_date, amount, note } spis z natury w ciągu roku
 * - delete_inventory: { id }
 * Zmiany w księgach robi księgowa.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Księgi prowadzi księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const now = new Date().toISOString()
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json({ error: isMissingTable(err) ? MISSING_SQL : err?.message || 'Nie udało się zapisać' }, { status: isMissingTable(err) ? 409 : 500 })

  switch (body.action) {
    case 'settings': {
      const year = yearOf(body.year)
      if (!year) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
      const src = (body.settings ?? {}) as Record<string, unknown>
      const row: Record<string, unknown> = { ...DEFAULT_PIT_SETTINGS(companyId!, year), updated_at: now, updated_by: userId }
      for (const f of SETTINGS_FIELDS) if (f in src) row[f] = src[f] === '' ? null : src[f]
      if (!['duzy', 'preferencyjny', 'ulga_na_start', 'brak'].includes(String(row.zus_variant))) row.zus_variant = 'duzy'
      if (!['monthly', 'quarterly'].includes(String(row.settlement_period))) row.settlement_period = 'monthly'
      for (const f of ['zus_base_override', 'zus_accident_rate', 'ryczalt_default_rate', 'inventory_start', 'inventory_end'] as const) {
        if (row[f] != null) row[f] = cleanAmount(row[f])
      }
      row.income_share = Math.min(100, Math.max(0, cleanAmount(row.income_share ?? 100))) || 100
      row.loss_deduction = Math.max(0, cleanAmount(row.loss_deduction))
      if (row.owner_birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(row.owner_birth_date))) row.owner_birth_date = null
      if (row.tax_office_code && !/^\d{4}$/.test(String(row.tax_office_code))) {
        return NextResponse.json({ error: 'Kod urzędu skarbowego to 4 cyfry' }, { status: 400 })
      }
      const { error } = await supabase.from('pit_settings').upsert(row, { onConflict: 'company_id,year' })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'add_entry': {
      const e = (body.entry ?? {}) as Record<string, unknown>
      const date = String(e.entry_date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Podaj datę zdarzenia' }, { status: 400 })
      if (!String(e.doc_number ?? '').trim()) return NextResponse.json({ error: 'Podaj numer dowodu' }, { status: 400 })
      if (!String(e.description ?? '').trim()) return NextResponse.json({ error: 'Podaj opis zdarzenia' }, { status: 400 })
      const row: Record<string, unknown> = {
        company_id: companyId,
        entry_date: date,
        doc_number: String(e.doc_number).trim().slice(0, 256),
        ksef_number: String(e.ksef_number ?? '').trim() || null,
        counterparty_nip: String(e.counterparty_nip ?? '').replace(/[\s-]/g, '') || null,
        counterparty_country: String(e.counterparty_country ?? '').trim().toUpperCase().slice(0, 2) || null,
        counterparty_name: String(e.counterparty_name ?? '').trim().slice(0, 256) || null,
        counterparty_address: String(e.counterparty_address ?? '').trim().slice(0, 256) || null,
        description: String(e.description).trim().slice(0, 256),
        k16_desc: String(e.k16_desc ?? '').trim() || null,
        notes: String(e.notes ?? '').trim().slice(0, 256) || null,
        ryczalt_rate: e.ryczalt_rate === '' || e.ryczalt_rate == null ? null : cleanAmount(e.ryczalt_rate),
        created_by: userId,
      }
      for (const f of AMOUNT_FIELDS) row[f] = cleanAmount(e[f])
      if (!AMOUNT_FIELDS.some(f => row[f])) return NextResponse.json({ error: 'Wpisz kwotę w co najmniej jednej kolumnie' }, { status: 400 })
      const { data, error } = await supabase.from('kpir_entries').insert(row).select('id').single()
      if (error) return fail(error)
      return NextResponse.json({ ok: true, id: data.id })
    }
    case 'delete_entry': {
      const { error } = await supabase.from('kpir_entries').delete().eq('id', String(body.id ?? '')).eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'override': {
      const key = String(body.source_key ?? '')
      if (!/^(sale|ksefs|ksefz|doc|pay|dep|man):[\w-]+$/.test(key)) return NextResponse.json({ error: 'Nieprawidłowy zapis' }, { status: 400 })
      const row = {
        company_id: companyId,
        source_key: key,
        excluded: !!body.excluded,
        ryczalt_rate: body.ryczalt_rate === '' || body.ryczalt_rate == null ? null : cleanAmount(body.ryczalt_rate),
        updated_at: now,
        updated_by: userId,
      }
      const { error } = await supabase.from('kpir_overrides').upsert(row, { onConflict: 'company_id,source_key' })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'add_inventory': {
      const date = String(body.inventory_date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Podaj datę spisu' }, { status: 400 })
      const { error } = await supabase.from('kpir_inventories').insert({
        company_id: companyId,
        inventory_date: date,
        amount: cleanAmount(body.amount),
        note: String(body.note ?? '').trim() || null,
        created_by: userId,
      })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete_inventory': {
      const { error } = await supabase.from('kpir_inventories').delete().eq('id', String(body.id ?? '')).eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    default:
      return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
  }
}
