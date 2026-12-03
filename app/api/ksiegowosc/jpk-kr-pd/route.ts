import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { synthetic } from '@/lib/gl/chart'
import { accountMarkers, buildJpkKrPd, missingSettings, type JpkKrAccount, type JpkKrAdjustment, type JpkKrEntry, } from '@/lib/gl/jpk-kr-pd'
import { JPK_PD_MARKERS, JPK_POZ_MARKERS } from '@/lib/gl/jpk-kr-markers'
import { JPK_SETTING_KEYS as SETTING_KEYS, loadJpkSettings } from '@/lib/gl/jpk-settings-server'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_152 = 'Najpierw uruchom skrypt SQL 152-jpk-kr-pd.sql w Supabase.'
async function loadAccountsFull(companyId: string): Promise<{ accounts: JpkKrAccount[]; markersReady: boolean }> {
  const supabase = createServiceRoleClient()
  const full = await supabase.from('gl_accounts').select('number, name, type, bs_position, bs_position_credit, pl_position, tax_flag, jpk_marker, jpk_marker2, jpk_pd').eq('company_id', companyId).order('number')
  if (!full.error) return { accounts: (full.data ?? []) as JpkKrAccount[], markersReady: true }
  const basic = await supabase.from('gl_accounts').select('number, name, type, bs_position, bs_position_credit, pl_position').eq('company_id', companyId).order('number')
  if (isMissingTable(basic.error)) return { accounts: [], markersReady: false }
  if (basic.error) throw new Error(basic.error.message)
  return { accounts: (basic.data ?? []) as JpkKrAccount[], markersReady: false }
}

async function loadEntries(companyId: string, year: number): Promise<JpkKrEntry[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('gl_entries')
    .select('entry_no, journal, doc_number, doc_date, operation_date, booking_date, description, counterparty_nip, counterparty_name, source_key, posted_by, gl_lines(account_number, side, amount, description, counterparty_nip, counterparty_name)')
    .eq('company_id', companyId)
    .eq('year', year)
    .eq('status', 'posted')
    .order('entry_no')
    .limit(50_000)
  if (isMissingTable(error)) return []
  if (error) throw new Error(error.message)
  const rows = data ?? []

  // numery KSeF faktur sprzedaży (D_12)
  const ksef = new Map<string, string>()
  const ids = (prefix: string) => rows.map(r => String(r.source_key ?? '')).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length))
  for (const [prefix, table] of [['sale:', 'sales_invoices'], ['ksefs:', 'ksef_imported_invoices']] as const) {
    const list = ids(prefix)
    for (let i = 0; i < list.length; i += 300) {
      const { data: inv } = await supabase.from(table).select('id, ksef_number').in('id', list.slice(i, i + 300))
      for (const x of inv ?? []) if (x.ksef_number) ksef.set(prefix + x.id, x.ksef_number)
    }
  }
  // kto zaksięgował (D_9)
  const userIds = [...new Set(rows.map(r => r.posted_by).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (userIds.length) {
    const { data: users } = await supabase.from('users').select('id, name').in('id', userIds)
    for (const u of users ?? []) if (u.name) names.set(u.id, u.name)
  }

  return rows.map(r => ({
    entry_no: r.entry_no,
    journal: r.journal,
    doc_number: r.doc_number,
    doc_date: r.doc_date,
    operation_date: r.operation_date,
    booking_date: r.booking_date,
    description: r.description,
    counterparty_nip: r.counterparty_nip,
    counterparty_name: r.counterparty_name,
    posted_by_name: (r.posted_by && names.get(r.posted_by)) || null,
    ksef_number: (r.source_key && ksef.get(r.source_key)) || null,
    lines: ((r.gl_lines ?? []) as Record<string, unknown>[]).map(l => ({
      account_number: String(l.account_number),
      side: l.side as 'Wn' | 'Ma',
      amount: Number(l.amount) || 0,
      description: (l.description as string) || null,
      counterparty_nip: (l.counterparty_nip as string) || null,
      counterparty_name: (l.counterparty_name as string) || null,
    })),
  }))
}

/**
 * GET /api/ksiegowosc/jpk-kr-pd?company_id&year — ustawienia, znaczniki kont i braki.
 * GET …&format=xml[&purpose=2] — plik JPK_KR_PD z zaksięgowanych dowodów roku.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  try {
    const [{ ready, saved, settings, subject }, { accounts, markersReady }] = await Promise.all([loadJpkSettings(companyId!, year), loadAccountsFull(companyId!)])
    // dane z formularza (gdy nie są jeszcze zapisane albo brak tabeli 152) mają pierwszeństwo
    try {
      const fromForm = JSON.parse(sp.get('settings') ?? '{}') as Record<string, unknown>
      for (const k of SETTING_KEYS) if (typeof fromForm[k] === 'string' && fromForm[k]) (settings as unknown as Record<string, string>)[k] = String(fromForm[k]).trim().slice(0, 80)
    } catch {}
    const missing = missingSettings(settings, subject)

    if (sp.get('format') === 'xml') {
      if (missing.length) return NextResponse.json({ error: `Uzupełnij dane do JPK_KR_PD: ${missing.join(', ')}.` }, { status: 400 })
      const supabase = createServiceRoleClient()
      const [entries, { data: fy }, { data: adj }] = await Promise.all([
        loadEntries(companyId!, year),
        supabase.from('gl_fiscal_years').select('start_date, end_date').eq('company_id', companyId!).eq('year', year).maybeSingle(),
        supabase.from('cit_adjustments').select('kind, amount').eq('company_id', companyId!).eq('year', year),
      ])
      const out = buildJpkKrPd({
        subject,
        settings,
        year,
        fiscalFrom: fy?.start_date ?? undefined,
        fiscalTo: fy?.end_date ?? undefined,
        purpose: sp.get('purpose') === '2' ? 2 : 1,
        accounts,
        entries,
        adjustments: ((adj ?? []) as JpkKrAdjustment[]).map(a => ({ kind: a.kind, amount: Number(a.amount) || 0 })),
      })
      const nip = subject.nip.replace(/\D/g, '')
      return new NextResponse(out.xml, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Disposition': `attachment; filename="JPK_KR_PD-${nip}-${year}.xml"`,
          'Cache-Control': 'no-store',
          'X-Jpk-Warnings': encodeURIComponent(out.warnings.join(' | ')),
          'X-Jpk-Summary': `${out.entries};${out.lines};${out.accounts}`,
        },
      })
    }

    const byNumber = new Map(accounts.map(a => [a.number, a]))
    const rows = accounts.map(a => {
      const parent = synthetic(a.number) === a.number ? undefined : byNumber.get(synthetic(a.number))
      const m = accountMarkers(a, parent)
      return { number: a.number, name: a.name, jpk_marker: a.jpk_marker ?? null, jpk_marker2: a.jpk_marker2 ?? null, jpk_pd: a.jpk_pd ?? null, poz: m.poz, poz2: m.poz2, pd: m.pd }
    })
    return NextResponse.json({ ready: ready && markersReady, saved, settings, subject, missing, accounts: rows, canEdit: isAccountantFor(g.access) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/**
 * POST { company_id, action: 'settings', settings } — kod US i adres w układzie JPK.
 * POST { company_id, action: 'marker', number, jpk_marker, jpk_marker2, jpk_pd } — znaczniki konta (null = domyślne).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Księgi prowadzi księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const fail = (err: { code?: string; message?: string } | null) => {
    const missing = isMissingTable(err) || /jpk_/.test(err?.message ?? '')
    return NextResponse.json({ error: missing ? MISSING_152 : err?.message || 'Nie udało się' }, { status: missing ? 409 : 500 })
  }

  if (body.action === 'settings') {
    const s = (body.settings ?? {}) as Record<string, unknown>
    const row: Record<string, unknown> = { company_id: companyId, updated_by: g.access.user.id, updated_at: new Date().toISOString() }
    for (const k of SETTING_KEYS) row[k] = String(s[k] ?? '').trim().slice(0, 80) || null
    if (row.tax_office_code && !/^\d{4}$/.test(String(row.tax_office_code))) return NextResponse.json({ error: 'Kod urzędu skarbowego to 4 cyfry' }, { status: 400 })
    const { error } = await supabase.from('gl_jpk_settings').upsert(row, { onConflict: 'company_id' })
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'marker') {
    const pick = (v: unknown, dict: Record<string, string>) => (v && dict[String(v)] ? String(v) : null)
    const { error } = await supabase
      .from('gl_accounts')
      .update({ jpk_marker: pick(body.jpk_marker, JPK_POZ_MARKERS), jpk_marker2: pick(body.jpk_marker2, JPK_POZ_MARKERS), jpk_pd: pick(body.jpk_pd, JPK_PD_MARKERS) })
      .eq('company_id', companyId!)
      .eq('number', String(body.number ?? ''))
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}
