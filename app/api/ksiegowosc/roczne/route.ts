import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { glClient } from '@/lib/gl/db'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { synthetic } from '@/lib/gl/chart'
import { validateEntry } from '@/lib/gl/auto'
import { loadAccounts, loadLines, statements } from '@/lib/gl/ledger'
import { cashFlow } from '@/lib/gl/cashflow'
import { closingEntry, openingEntry } from '@/lib/gl/closing'
import { computeCit, monthlyPl } from '@/lib/gl/cit'
import { loadCit } from '@/lib/gl/cit-server'
import { loadStatementData } from '@/lib/gl/statement-server'
import { pickPrevious } from '@/lib/gl/previous-year'
import { ensureYearOpen, insertEntry } from '@/lib/gl/store'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_045 = 'Najpierw uruchom skrypt SQL 045-cit-zamkniecie-roku.sql w Supabase.'
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

/**
 * GET /api/ksiegowosc/roczne?company_id&year[&to][&buffer=1]
 * Bilans (z porównaniem do końca roku poprzedniego), RZiS, rachunek przepływów, CIT (zaliczki i CIT-8),
 * stan zamknięcia roku (ZAM, BO następnego roku).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear())
  const to = isDate(sp.get('to')) && sp.get('to')!.startsWith(String(year)) ? sp.get('to')! : `${year}-12-31`
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { accounts, ready } = await loadAccounts(companyId!)
  if (!ready) return NextResponse.json({ ready: false })
  try {
    const includeBuffer = sp.get('buffer') === '1'
    const [lines, prevLines, cit, { data: keys, error: keysErr }, { data: fy, error: fyErr }, saved] =
      await Promise.all([
        loadLines(companyId!, year, { includeBuffer, to }),
        loadLines(companyId!, year - 1, { includeBuffer }),
        loadCit(companyId!, year),
        supabase
          .from('gl_entries')
          .select('source_key, status')
          .eq('company_id', companyId!)
          .in('source_key', [`zam:${year}`, `bo:${year + 1}`]),
        supabase
          .from('gl_fiscal_years')
          .select('year, status')
          .eq('company_id', companyId!)
          .in('year', [year, year + 1]),
        loadStatementData(companyId!, year),
      ])
    // Bez tego zamknięty rok wyglądałby jak otwarty (audyt A-10)
    if (keysErr ?? fyErr) throw new Error((keysErr ?? fyErr)!.message)
    // dekret ZAM pomijamy: RZiS pokazuje obroty roku, a wynik i tak trafia do pasywów A.VII
    const noZam = (ls: typeof lines) => ls.filter(l => l.journal !== 'ZAM')
    const close = statements(noZam(lines), accounts, to)
    const open = statements(
      lines.filter(l => l.journal === 'BO'),
      accounts,
      `${year}-01-01`,
    )
    // rok poprzedni: z ksiąg albo wpisany ręcznie w zakładce „e-Sprawozdanie”
    const prev = pickPrevious(
      saved.previous,
      prevLines.length ? statements(noZam(prevLines), accounts, `${year - 1}-12-31`) : null,
    )
    const pl = monthlyPl(lines, accounts, cit.taxFlags)
    return NextResponse.json({
      ready: true,
      canEdit: isAccountantFor(g.access),
      year,
      to,
      statements: close,
      previous: prev,
      opening: open,
      cashFlow: cashFlow(open, close),
      cit: { ...cit, result: computeCit(pl, cit.adjustments, cit.settings, cit.settings.loss_deduction) },
      plAccounts: accounts
        .filter(a => a.pl_position)
        .map(a => ({ number: a.number, name: a.name, pl_position: a.pl_position })),
      closing: {
        zam: (keys ?? []).find(k => k.source_key === `zam:${year}`)?.status ?? null,
        bo: (keys ?? []).find(k => k.source_key === `bo:${year + 1}`)?.status ?? null,
        status: (fy ?? []).find(f => f.year === year)?.status ?? 'open',
        nextStatus: (fy ?? []).find(f => f.year === year + 1)?.status ?? null,
      },
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/**
 * POST { company_id, action, year, ... }
 *  cit_settings { settings }, add_adjustment { month, kind, amount, description }, delete_adjustment { id },
 *  tax_flag { number, flag: 'nkup'|'npnp'|null },
 *  closing_entry — dekret ZAM do bufora (przeksięgowanie wynikowych na 860),
 *  opening_balance — dekret BO roku następnego do bufora (z sald na 31.12)
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const supabase = glClient(g.access.user.id, `roczne:${String(body.action ?? '')}`)
  const year = Number(body.year)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return apiError(400, 'invalid_year')
  const fail = (err: { code?: string; message?: string } | null) => {
    const missing = isMissingTable(err) || /tax_flag/.test(safeErrorText(err?.message) ?? '')
    return NextResponse.json(
      { error: missing ? MISSING_045 : safeErrorText(err?.message) || 'Nie udało się' },
      { status: missing ? 409 : 500 },
    )
  }

  switch (body.action) {
    case 'cit_settings': {
      const s = body.settings ?? {}
      const row = {
        company_id: companyId,
        year,
        rate: Number(s.rate) === 9 ? 9 : 19,
        method: ['monthly', 'quarterly', 'simplified'].includes(s.method) ? s.method : 'monthly',
        simplified_tax: s.simplified_tax === '' || s.simplified_tax == null ? null : Number(s.simplified_tax) || 0,
        loss_deduction: Math.max(0, Number(s.loss_deduction) || 0),
        estonian: !!s.estonian,
        updated_at: new Date().toISOString(),
      }
      const { error } = await supabase.from('cit_settings').upsert(row, { onConflict: 'company_id,year' })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'add_adjustment': {
      const month = Number(body.month)
      const amount = Number(String(body.amount ?? '').replace(',', '.'))
      if (
        !(month >= 1 && month <= 12) ||
        !(amount > 0) ||
        !['nkup', 'npnp', 'kup', 'przychod', 'darowizna'].includes(body.kind)
      )
        return NextResponse.json({ error: 'Podaj miesiąc, rodzaj i kwotę' }, { status: 400 })
      const { error } = await supabase.from('cit_adjustments').insert({
        company_id: companyId,
        year,
        month,
        kind: body.kind,
        amount,
        description: String(body.description ?? '').slice(0, 300) || null,
      })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete_adjustment': {
      const { error } = await supabase
        .from('cit_adjustments')
        .delete()
        .eq('id', String(body.id ?? ''))
        .eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'tax_flag': {
      const flag = body.flag === 'nkup' || body.flag === 'npnp' ? body.flag : null
      const { error } = await supabase
        .from('gl_accounts')
        .update({ tax_flag: flag })
        .eq('company_id', companyId!)
        .eq('number', String(body.number ?? ''))
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'closing_entry':
    case 'opening_balance': {
      const closingYear = body.action === 'closing_entry' ? year : year + 1
      const closed = await ensureYearOpen(companyId!, closingYear)
      if (closed) return NextResponse.json({ error: closed }, { status: 400 })
      const key = body.action === 'closing_entry' ? `zam:${year}` : `bo:${year + 1}`
      const { data: existing } = await supabase
        .from('gl_entries')
        .select('id, status')
        .eq('company_id', companyId!)
        .eq('source_key', key)
        .maybeSingle()
      if (existing?.status === 'posted')
        return NextResponse.json(
          {
            error:
              body.action === 'closing_entry'
                ? 'Dekret zamknięcia jest już zaksięgowany.'
                : 'Bilans otwarcia jest już zaksięgowany. Zmiany wprowadź PK w nowym roku.',
          },
          { status: 400 },
        )
      if (existing) await supabase.from('gl_entries').delete().eq('id', existing.id)
      const { count, error: bufferErr } = await supabase
        .from('gl_entries')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId!)
        .eq('year', year)
        .eq('status', 'buffer')
      if (bufferErr || count === null)
        return NextResponse.json(
          { error: 'Nie udało się sprawdzić bufora. Dekret nie powstał – spróbuj ponownie za chwilę.' },
          { status: 503 },
        )
      if (count)
        return NextResponse.json(
          { error: `W buforze roku ${year} jest ${count} dowodów. Zaksięguj je najpierw, żeby salda były ostateczne.` },
          { status: 400 },
        )
      const { accounts } = await loadAccounts(companyId!)
      const lines = await loadLines(companyId!, year, {})
      const entry =
        body.action === 'closing_entry' ? closingEntry(lines, accounts, year) : openingEntry(lines, accounts, year)
      if (!entry) return NextResponse.json({ error: 'Brak sald do przeniesienia' }, { status: 400 })
      const known = new Set(accounts.map(a => a.number))
      const unknown = [
        ...new Set(entry.lines.map(l => l.account_number).filter(n => !known.has(n) && !known.has(synthetic(n)))),
      ]
      if (unknown.length)
        return NextResponse.json({ error: `Brak kont w planie kont: ${unknown.join(', ')}` }, { status: 400 })
      const err = validateEntry(entry)
      if (err) return NextResponse.json({ error: err }, { status: 400 })
      const r = await insertEntry(
        companyId!,
        entry,
        g.access.user.id,
        body.action === 'closing_entry' ? 'closing_entry' : 'opening_balance',
      )
      if ('error' in r && r.error) return fail(r.error)
      return NextResponse.json({ ok: true, lines: entry.lines.length })
    }
    default:
      return apiError(400, 'unknown_action')
  }
}
