import { FX_REALIZED_ACCOUNTS } from '@/lib/gl/fx-accounts'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { chunks, fetchAll, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor, isChiefAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { DEFAULT_CHART, synthetic } from '@/lib/gl/chart'
import {
  NKUP_DEPRECIATION_ACCOUNT,
  proposeEntries,
  validateEntry,
  type GlEntryInput,
  type ProposeInfo,
} from '@/lib/gl/auto'
import { loadAccounts, loadLines, statements, turnover } from '@/lib/gl/ledger'
import { ensureYearOpen, insertEntry } from '@/lib/gl/store'
import { glClient } from '@/lib/gl/db'
import { stornoEntry, type StornoKind } from '@/lib/gl/storno'
import { entryHash } from '@/lib/gl/hash'
import { blocking, warnings } from '@/lib/gl/checks'
import { applyRules, learnFromEdit, type PostingRule, type Proposal } from '@/lib/gl/posting-rules'
import { suggestAccounts } from '@/lib/gl/posting-ai'
import { PERIODS_SQL, loadPeriods, monthSnapshot, periodClosedError, runMonthChecks } from '@/lib/gl/periods-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { round2 } from '@/lib/utils'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

const MISSING_SQL = 'Najpierw uruchom skrypt SQL 044-pelna-ksiegowosc.sql w Supabase.'
/**
 * Data i status każdego dowodu roku – wszystkie wiersze stronami (PostgREST oddaje najwyżej 1000 wierszy,
 * więc duży limit i tak ucinał listę i zamknięcie roku nie widziało otwartych miesięcy spoza pierwszych 1000 dowodów).
 */
async function yearEntryMonths(companyId: string, year: number) {
  const supabase = createServiceRoleClient()
  return fetchAll<{ booking_date: string; status: string }>((a, b) =>
    supabase
      .from('gl_entries')
      .select('booking_date, status')
      .eq('company_id', companyId)
      .eq('year', year)
      .order('id')
      .range(a, b),
  )
}

const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

/**
 * GET /api/ksiegowosc?company_id&year&view=journal|accounts|turnover|ledger|statements|history|periods|checks|snapshot[&month][&account][&buffer=1][&entry_id]
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear())
  const view = sp.get('view') ?? 'journal'
  const month = Number(sp.get('month') ?? 0)
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { accounts, ready } = await loadAccounts(companyId!)
  const base = { ready, canEdit: isAccountantFor(g.access), canReopen: isChiefAccountantFor(g.access), year }
  if (!ready) return NextResponse.json({ ...base, accounts: [] })
  const from = month ? `${year}-${String(month).padStart(2, '0')}-01` : `${year}-01-01`
  const to = month ? new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) : `${year}-12-31`
  try {
    switch (view) {
      case 'accounts':
        return NextResponse.json({ ...base, accounts })
      case 'journal': {
        const status = sp.get('status')
        // Wszystkie dowody okresu stronami (PostgREST oddaje najwyżej 1000 wierszy – A2-01)
        const data = await fetchAll<Record<string, unknown> & { id: string; status: string }>((a, b) => {
          let q = supabase
            .from('gl_entries')
            .select('*, gl_lines(*)')
            .eq('company_id', companyId!)
            .eq('year', year)
            .gte('booking_date', from)
            .lte('booking_date', to)
          if (status === 'buffer' || status === 'posted') q = q.eq('status', status)
          return q.order('booking_date').order('entry_no', { nullsFirst: false }).order('id').range(a, b)
        })
        const { data: fy } = await supabase
          .from('gl_fiscal_years')
          .select('*')
          .eq('company_id', companyId!)
          .eq('year', year)
          .maybeSingle()
        // Które dowody z listy mają już storno (może być w innym miesiącu)
        const postedIds = (data ?? []).filter(e => e.status === 'posted').map(e => e.id as string)
        const reversedBy: Record<string, { id: string; doc_number: string; status: string }> = {}
        const { data: rev, error: revErr } = await rowsIn(postedIds, part =>
          supabase
            .from('gl_entries')
            .select('id, doc_number, status, reversal_of')
            .eq('company_id', companyId!)
            .in('reversal_of', part),
        )
        if (revErr) throw new Error(revErr.message)
        for (const r of rev)
          reversedBy[r.reversal_of as string] = { id: r.id, doc_number: r.doc_number, status: r.status }
        // Sumy ciągłe dziennika: obroty zaksięgowanych dowodów roku przed tym miesiącem (z przeniesienia)
        let carry = 0
        if (month > 1) {
          const prior = await loadLines(companyId!, year, {
            to: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10),
          })
          carry = Math.round(prior.filter(l => l.side === 'Wn').reduce((s, l) => s + l.amount, 0) * 100) / 100
        }
        const { periods } = await loadPeriods(companyId!, year).catch(() => ({ periods: [] }))
        const period = month
          ? (periods.find(p => p.period === `${year}-${String(month).padStart(2, '0')}`) ?? null)
          : null
        return NextResponse.json({ ...base, accounts, entries: data ?? [], fiscalYear: fy, reversedBy, carry, period })
      }
      case 'turnover': {
        const lines = await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', to })
        return NextResponse.json({
          ...base,
          accounts,
          rows: turnover(lines, accounts, from, to, sp.get('level') === 'analytic' ? 'analytic' : 'synthetic'),
        })
      }
      case 'ledger': {
        const account = sp.get('account') ?? ''
        const lines = await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', account, to })
        return NextResponse.json({ ...base, accounts, lines })
      }
      case 'statements': {
        const lines = await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', to })
        return NextResponse.json({ ...base, accounts, statements: statements(lines, accounts, to), to })
      }
      case 'periods': {
        const { periods, ready: pReady } = await loadPeriods(companyId!, year)
        if (!pReady) return NextResponse.json({ ...base, periodsReady: false, periods: [], months: [] })
        const counts = await yearEntryMonths(companyId!, year)
        const months = Array.from({ length: 12 }, (_, i) => {
          const p = `${year}-${String(i + 1).padStart(2, '0')}`
          const rows = counts.filter(e => String(e.booking_date).startsWith(p))
          return {
            status: 'open',
            ...(periods.find(x => x.period === p) ?? {}),
            period: p,
            posted: rows.filter(e => e.status === 'posted').length,
            buffer: rows.filter(e => e.status === 'buffer').length,
          }
        })
        const ids = [...new Set(periods.map(p => p.closed_by).filter(Boolean))] as string[]
        const { data: users } = ids.length
          ? await supabase.from('users').select('id, name').in('id', ids)
          : { data: [] }
        const names = Object.fromEntries((users ?? []).map(u => [u.id, u.name]))
        return NextResponse.json({
          ...base,
          periodsReady: true,
          months: months.map(m => ({
            ...m,
            closed_by_name: 'closed_by' in m && m.closed_by ? (names[m.closed_by] ?? null) : null,
          })),
        })
      }
      case 'checks': {
        const ym = `${year}-${String(month).padStart(2, '0')}`
        if (!month) return apiError(400, 'month_required')
        const { checks } = await runMonthChecks(companyId!, ym)
        return NextResponse.json({ ...base, month: ym, checks })
      }
      case 'rules': {
        const { data, error } = await supabase
          .from('gl_posting_rules')
          .select('kind, match_key, match_label, account_number, hits, updated_at')
          .eq('company_id', companyId!)
          .order('updated_at', { ascending: false })
        return NextResponse.json({ ...base, rulesReady: !error, rules: data ?? [] })
      }
      case 'snapshot': {
        const ym = `${year}-${String(month).padStart(2, '0')}`
        const { data, error } = await supabase
          .from('gl_period_snapshots')
          .select('id, period, rows, totals, checks, created_by, created_at')
          .eq('company_id', companyId!)
          .eq('period', ym)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (error) throw new Error(isMissingTable(error) ? PERIODS_SQL : error.message)
        return NextResponse.json({ ...base, snapshot: data })
      }
      case 'history': {
        // Historia zmian dowodu (z zapisami) albo roku obrotowego, z gl_audit_log
        const entryId = sp.get('entry_id')
        let q = supabase
          .from('gl_audit_log')
          .select('id, table_name, op, actor, action, old_data, new_data, created_at')
          .eq('company_id', companyId!)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(300)
        if (entryId)
          q = q.or(
            `and(table_name.eq.gl_entries,row_key.eq.${entryId}),and(table_name.eq.gl_lines,parent_key.eq.${entryId})`,
          )
        else
          q = q
            .in('table_name', ['gl_fiscal_years', 'gl_periods'])
            .or(`row_key.eq.${year},new_data->>period.like.${year}-*,old_data->>period.like.${year}-*`)
        if (entryId && !/^[0-9a-f-]{36}$/i.test(entryId))
          return NextResponse.json({ error: 'Nieprawidłowy dowód' }, { status: 400 })
        const { data, error } = await q
        if (error)
          throw new Error(
            isMissingTable(error)
              ? 'Historia zmian zacznie działać po uruchomieniu skryptu SQL 184-ksiegi-audyt-storno.sql.'
              : error.message,
          )
        const ids = [...new Set((data ?? []).map(r => r.actor).filter(a => !a.startsWith('system:')))]
        const { data: users } = ids.length
          ? await supabase.from('users').select('id, name').in('id', ids)
          : { data: [] }
        const names = new Map((users ?? []).map(u => [u.id, u.name]))
        return NextResponse.json({
          ...base,
          events: (data ?? []).map(r => ({
            ...r,
            actor_name: names.get(r.actor) ?? (r.actor.startsWith('system:') ? 'System (poza aplikacją)' : r.actor),
          })),
        })
      }
      default:
        return NextResponse.json({ error: 'Nieznany widok' }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/**
 * POST { company_id, action, ... }
 *  init_chart — wzorcowy plan kont, add_account, delete_account,
 *  generate { month } — propozycje dekretów z dokumentów do bufora,
 *  save_entry { entry } — dowód ręczny (PK) do bufora, delete_entry { id } — tylko z bufora,
 *  post { ids? | month } — księgowanie z bufora z numeracją dziennika,
 *  reverse { id, booking_date, reason, kind: 'red'|'black' } — storno zaksięgowanego dowodu do bufora,
 *  close_month { month, acknowledged: { kod: komentarz } } — kontrole, zamrożone zestawienie, zamknięcie miesiąca,
 *  reopen_month { month, reason } — tylko główna księgowa,
 *  close_year / reopen_year { year, reason } — otwarcie zamkniętego roku tylko główna księgowa, z powodem
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const userId = g.access.user.id
  const supabase = glClient(userId, String(body.action ?? ''))
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json(
      { error: isMissingTable(err) ? MISSING_SQL : safeErrorText(err?.message) || 'Nie udało się' },
      { status: isMissingTable(err) ? 409 : 500 },
    )

  switch (body.action) {
    case 'init_chart': {
      const rows = DEFAULT_CHART.map(a => ({
        company_id: companyId,
        number: a.number,
        name: a.name,
        type: a.type,
        bs_position: a.bs ?? null,
        bs_position_credit: a.bsCredit ?? null,
        pl_position: a.pl ?? null,
        settlement: !!a.settlement,
      }))
      const { error } = await supabase
        .from('gl_accounts')
        .upsert(rows, { onConflict: 'company_id,number', ignoreDuplicates: true })
      if (error) return fail(error)
      return NextResponse.json({ ok: true, added: rows.length })
    }
    case 'add_account': {
      const number = String(body.number ?? '').trim()
      const name = String(body.name ?? '').trim()
      if (!/^[0-9][0-9A-Za-z.-]*$/.test(number) || !name)
        return NextResponse.json({ error: 'Podaj numer (np. 402-1) i nazwę konta' }, { status: 400 })
      const { accounts } = await loadAccounts(companyId!)
      const parent = accounts.find(a => a.number === synthetic(number))
      const { error } = await supabase.from('gl_accounts').insert({
        company_id: companyId,
        number,
        name: name.slice(0, 200),
        type: body.type || parent?.type || 'aktywno-pasywne',
        bs_position: body.bs_position ?? parent?.bs_position ?? null,
        bs_position_credit: body.bs_position_credit ?? parent?.bs_position_credit ?? null,
        pl_position: body.pl_position ?? parent?.pl_position ?? null,
        settlement: body.settlement ?? parent?.settlement ?? false,
      })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete_account': {
      const number = String(body.number ?? '')
      const { count } = await supabase
        .from('gl_lines')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId!)
        .eq('account_number', number)
      if (count)
        return NextResponse.json(
          { error: 'Konto ma zapisy, nie można go usunąć (możesz je wyłączyć)' },
          { status: 400 },
        )
      const { error } = await supabase.from('gl_accounts').delete().eq('company_id', companyId!).eq('number', number)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'generate': {
      const month = String(body.month ?? '')
      if (!/^\d{4}-\d{2}$/.test(month)) return apiError(400, 'month_required')
      const closed =
        (await ensureYearOpen(companyId!, Number(month.slice(0, 4)))) ??
        (await periodClosedError(companyId!, `${month}-01`))
      if (closed) return NextResponse.json({ error: closed }, { status: 400 })
      // Propozycje ze schematów + zapamiętane wybory księgowej (dostawca / kontrahent → konto), z oceną pewności
      const { data: rules, error: rulesErr } = await supabase
        .from('gl_posting_rules')
        .select('kind, match_key, match_label, account_number, hits')
        .eq('company_id', companyId!)
      if (rulesErr && !isMissingTable(rulesErr)) return fail(rulesErr)
      const info: ProposeInfo = { foreignBankSkipped: 0 }
      let proposed: GlEntryInput[]
      try {
        proposed = await proposeEntries(companyId!, month, info)
      } catch (e) {
        return fail(e as { code?: string; message?: string })
      }
      const proposals = applyRules(proposed, (rules ?? []) as PostingRule[])
      if (proposals.some(p => p.lines.some(l => l.account_number === NKUP_DEPRECIATION_ACCOUNT))) {
        // Konto amortyzacji NKUP (plan bilansowy wyższy niż podatkowy, auto ponad limit) ze znacznikiem do CIT i JPK_KR_PD
        await supabase.from('gl_accounts').upsert(
          {
            company_id: companyId,
            number: NKUP_DEPRECIATION_ACCOUNT,
            name: 'Amortyzacja niestanowiąca kosztu podatkowego',
            type: 'wynikowe',
            pl_position: 'B.I',
            settlement: false,
            tax_flag: 'nkup',
          },
          { onConflict: 'company_id,number', ignoreDuplicates: true },
        )
      }
      const fxAccounts = FX_REALIZED_ACCOUNTS.filter(a =>
        proposals.some(p => p.lines.some(l => l.account_number === a.number)),
      )
      if (fxAccounts.length) {
        const { error } = await supabase.from('gl_accounts').upsert(
          fxAccounts.map(a => ({ company_id: companyId, settlement: false, ...a })),
          { onConflict: 'company_id,number', ignoreDuplicates: true },
        )
        if (error) return fail(error)
      }
      // Istniejące dowody stronami: przy ponad 1000 dowodów część kluczy nie wracała, program dodawał dowód drugi raz,
      // trafiał na unikalny indeks i przestawał dobierać nowe dokumenty (AR1-N04)
      let have: Set<string>
      try {
        const existing = await fetchAll<{ source_key: string }>((a, b) =>
          supabase
            .from('gl_entries')
            .select('source_key')
            .eq('company_id', companyId!)
            .not('source_key', 'is', null)
            .order('id')
            .range(a, b),
        )
        have = new Set(existing.map(e => e.source_key))
      } catch (e) {
        return fail(e as { code?: string; message?: string })
      }
      let added = 0
      for (const p of proposals) {
        if (p.source_key && have.has(p.source_key)) continue
        const r = await insertEntry(companyId!, p, userId, 'generate')
        if ('error' in r && r.error) {
          // Ten sam dokument zadekretowany w międzyczasie (druga karta) – to nie błąd, idziemy dalej
          if (p.source_key && (r.error as { code?: string }).code === '23505') continue
          return fail(r.error)
        }
        added++
      }
      return NextResponse.json({
        ok: true,
        added,
        skipped: proposals.length - added,
        foreign_bank_skipped: info.foreignBankSkipped,
      })
    }
    case 'save_entry': {
      const e = body.entry as GlEntryInput
      if (!e || !isDate(e.booking_date) || !isDate(e.doc_date))
        return NextResponse.json({ error: 'Podaj daty dowodu i księgowania' }, { status: 400 })
      if (!String(e.doc_number ?? '').trim() || !String(e.description ?? '').trim())
        return NextResponse.json({ error: 'Podaj numer i opis dowodu' }, { status: 400 })
      e.lines = (e.lines ?? []).map(l => ({
        ...l,
        amount: Number(String(l.amount).replace(',', '.')) || 0,
        account_number: String(l.account_number ?? '').trim(),
      }))
      const err = validateEntry(e)
      if (err) return NextResponse.json({ error: err }, { status: 400 })
      const { accounts } = await loadAccounts(companyId!)
      const known = new Set(accounts.map(a => a.number))
      const unknown = e.lines.map(l => l.account_number).filter(n => !known.has(n) && !known.has(synthetic(n)))
      if (unknown.length)
        return NextResponse.json(
          { error: `Brak kont w planie kont: ${[...new Set(unknown)].join(', ')}` },
          { status: 400 },
        )
      const closed =
        (await ensureYearOpen(companyId!, Number(e.booking_date.slice(0, 4)))) ??
        (await periodClosedError(companyId!, e.booking_date))
      if (closed) return NextResponse.json({ error: closed }, { status: 400 })
      const keep: { source_key: string | null; learned: string | null } = { source_key: null, learned: null }
      if (body.id) {
        const { data: old } = await supabase
          .from('gl_entries')
          .select('*, gl_lines(*)')
          .eq('id', String(body.id))
          .eq('company_id', companyId!)
          .maybeSingle()
        if (old?.status !== 'buffer')
          return NextResponse.json(
            { error: 'Zaksięgowanego dowodu nie można zmienić. Zrób storno albo korektę PK.' },
            { status: 400 },
          )
        // Poprawiona propozycja z dokumentu zachowuje klucz źródła (bez dublowania przy ponownej dekretacji),
        // a zmienione konto kosztu / konto z wyciągu zapamiętujemy dla dostawcy / kontrahenta
        keep.source_key = old.source_key ?? null
        const rule = learnFromEdit(
          {
            ...(old as unknown as Proposal),
            lines: ((old.gl_lines ?? []) as GlEntryInput['lines']).map(l => ({ ...l, amount: Number(l.amount) })),
          },
          e,
        )
        if (rule) {
          const { data: cur } = await supabase
            .from('gl_posting_rules')
            .select('account_number, hits')
            .eq('company_id', companyId!)
            .eq('kind', rule.kind)
            .eq('match_key', rule.match_key)
            .maybeSingle()
          const hits = cur && cur.account_number === rule.account_number ? (cur.hits ?? 0) + 1 : 1
          const { error: re } = await glClient(userId, 'learn_rule')
            .from('gl_posting_rules')
            .upsert(
              { company_id: companyId, ...rule, hits, last_by: userId, updated_at: new Date().toISOString() },
              { onConflict: 'company_id,kind,match_key' },
            )
          if (!re) keep.learned = `Zapamiętano: ${rule.match_label ?? rule.match_key} → konto ${rule.account_number}`
        }
        await glClient(userId, 'save_entry')
          .from('gl_entries')
          .delete()
          .eq('id', String(body.id))
          .eq('company_id', companyId!)
      }
      const r = await insertEntry(
        companyId!,
        {
          ...e,
          journal: e.journal || 'PK',
          source_key: keep.source_key,
          ai_confidence: keep.source_key ? 100 : null,
          ai_reason: keep.source_key ? 'Sprawdzone i poprawione przez księgową' : null,
        },
        userId,
        'save_entry',
      )
      if ('error' in r && r.error) return fail(r.error)
      return NextResponse.json({ ok: true, id: r.id, learned: keep.learned })
    }
    case 'ai_suggest': {
      // Podpowiedź konta od AI dla niepewnych propozycji w buforze (zakupy bez kategorii, wyciągi „do wyjaśnienia”)
      const month = String(body.month ?? '')
      if (!/^\d{4}-\d{2}$/.test(month)) return apiError(400, 'month_required')
      const out = await suggestAccounts(companyId!, month, userId)
      return NextResponse.json({ ok: true, ...out })
    }
    case 'delete_rule': {
      const { error } = await glClient(userId, 'delete_rule')
        .from('gl_posting_rules')
        .delete()
        .eq('company_id', companyId!)
        .eq('kind', String(body.kind ?? ''))
        .eq('match_key', String(body.match_key ?? ''))
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete_entry': {
      const { data: old } = await supabase
        .from('gl_entries')
        .select('status')
        .eq('id', String(body.id ?? ''))
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!old) return NextResponse.json({ error: 'Nie znaleziono dowodu' }, { status: 404 })
      if (old.status !== 'buffer')
        return NextResponse.json({ error: 'Usunąć można tylko dowód z bufora' }, { status: 400 })
      const { error } = await supabase
        .from('gl_entries')
        .delete()
        .eq('id', String(body.id))
        .eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'post': {
      // Kolejność łańcucha hashy: data księgowania, utworzenie, id (stabilne strony fetchAll – bufor może mieć > 1000 dowodów)
      const build = (from: number, to: number) => {
        let q = supabase
          .from('gl_entries')
          .select('id, year, booking_date, entry_no')
          .eq('company_id', companyId!)
          .eq('status', 'buffer')
        if (Array.isArray(body.ids) && body.ids.length) q = q.in('id', body.ids.map(String))
        else {
          const [y, m] = String(body.month).split('-').map(Number)
          q = q
            .gte('booking_date', `${body.month}-01`)
            .lte('booking_date', new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10))
        }
        return q.order('booking_date').order('created_at').order('id').range(from, to)
      }
      if (!(Array.isArray(body.ids) && body.ids.length) && !/^\d{4}-\d{2}$/.test(String(body.month ?? '')))
        return NextResponse.json({ error: 'Wskaż dowody albo miesiąc' }, { status: 400 })
      let buf: { id: string; year: number; booking_date: string; entry_no: number | null }[]
      try {
        buf = await fetchAll(build)
      } catch (e) {
        return fail(e as { code?: string; message?: string })
      }
      // Treść dowodów z liniami do sumy kontrolnej: porcjami po 200 zamiast zapytania na każdy dowód
      type FullEntry = {
        id: string
        company_id: string
        year: number
        journal: string
        doc_number: string
        doc_date: string
        booking_date: string
        description: string
        counterparty_nip: string | null
        gl_lines: { account_number: string; side: string; amount: number }[] | null
      }
      const fullById = new Map<string, FullEntry>()
      for (const part of chunks(buf.map(e => e.id))) {
        const { data: rows, error: fe } = await supabase
          .from('gl_entries')
          .select(
            'id, company_id, year, journal, doc_number, doc_date, booking_date, description, counterparty_nip, gl_lines(account_number, side, amount)',
          )
          .in('id', part)
        if (fe) return fail(fe)
        for (const r of (rows ?? []) as FullEntry[]) fullById.set(r.id, r)
      }
      let posted = 0
      const nextNo = new Map<number, number>()
      const lastHash = new Map<number, string | null>()
      const closedMsg = new Map<string, string | null>()
      // Rok sprawdzany raz (wcześniej zapytanie do gl_fiscal_years przy każdym dowodzie)
      const yearClosed = new Map<number, string | null>()
      for (const e of buf) {
        if (!yearClosed.has(e.year)) yearClosed.set(e.year, await ensureYearOpen(companyId!, e.year))
        const closed = yearClosed.get(e.year)
        if (closed) return NextResponse.json({ error: closed }, { status: 400 })
        const p = String(e.booking_date).slice(0, 7)
        if (!closedMsg.has(p)) closedMsg.set(p, await periodClosedError(companyId!, String(e.booking_date)))
        if (closedMsg.get(p))
          return NextResponse.json({ error: `${closedMsg.get(p)} Zaksięgowano: ${posted}.` }, { status: 400 })
        if (!nextNo.has(e.year)) {
          const { data: last } = await supabase
            .from('gl_entries')
            .select('entry_no, hash')
            .eq('company_id', companyId!)
            .eq('year', e.year)
            .not('entry_no', 'is', null)
            .order('entry_no', { ascending: false })
            .limit(1)
            .maybeSingle()
          nextNo.set(e.year, (last?.entry_no ?? 0) + 1)
          lastHash.set(e.year, (last?.hash as string | null | undefined) ?? null)
        }
        const no = nextNo.get(e.year)!
        // Suma kontrolna dowodu w łańcuchu roku (kontrola „Sumy kontrolne” przy zamknięciu miesiąca)
        const full = fullById.get(e.id)
        // Bilans dowodu sprawdzany ponownie przy księgowaniu (bufor mógł się zmienić od zapisu)
        const fl = (full?.gl_lines ?? []) as { side: string; amount: number }[]
        const sideSum = (side: string) =>
          round2(fl.filter(l => l.side === side).reduce((t, l) => t + Number(l.amount || 0), 0))
        if (!fl.length || sideSum('Wn') !== sideSum('Ma'))
          return NextResponse.json(
            {
              error: `Dowód ${String(full?.doc_number ?? '')} ${fl.length ? `nie bilansuje się (Wn ${sideSum('Wn')} ≠ Ma ${sideSum('Ma')})` : 'nie ma zapisów'}. Popraw go w buforze. Zaksięgowano: ${posted}.`,
            },
            { status: 400 },
          )
        const prevHash = lastHash.get(e.year) ?? null
        const hash = full
          ? entryHash(
              {
                ...full,
                entry_no: no,
                lines: (full.gl_lines ?? []) as { account_number: string; side: string; amount: number }[],
              },
              prevHash,
            )
          : null
        const { error: ue } = await supabase
          .from('gl_entries')
          .update({
            status: 'posted',
            entry_no: no,
            posted_by: userId,
            posted_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...(hash ? { hash, prev_hash: prevHash } : {}),
          })
          .eq('id', e.id)
          .eq('status', 'buffer')
        if (ue) return fail(ue)
        nextNo.set(e.year, no + 1)
        lastHash.set(e.year, hash)
        posted++
      }
      return NextResponse.json({ ok: true, posted })
    }
    case 'reverse': {
      const id = String(body.id ?? '')
      const reason = String(body.reason ?? '').trim()
      const kind: StornoKind = body.kind === 'black' ? 'black' : 'red'
      if (reason.length < 5)
        return NextResponse.json({ error: 'Podaj powód storna (co najmniej 5 znaków)' }, { status: 400 })
      if (!isDate(body.booking_date)) return NextResponse.json({ error: 'Podaj datę storna' }, { status: 400 })
      const { data: src } = await supabase
        .from('gl_entries')
        .select('*, gl_lines(*)')
        .eq('id', id)
        .eq('company_id', companyId!)
        .maybeSingle()
      if (!src) return NextResponse.json({ error: 'Nie znaleziono dowodu' }, { status: 404 })
      if (src.status !== 'posted')
        return NextResponse.json(
          { error: 'Storno robi się tylko do zaksięgowanego dowodu. Dowód z bufora możesz poprawić albo usunąć.' },
          { status: 400 },
        )
      if (src.reversal_of)
        return NextResponse.json(
          { error: 'To jest dowód storna. Jeśli storno było błędne, zaksięguj nowy dowód PK.' },
          { status: 400 },
        )
      const { data: prev } = await supabase
        .from('gl_entries')
        .select('doc_number')
        .eq('company_id', companyId!)
        .eq('reversal_of', id)
        .maybeSingle()
      if (prev) return NextResponse.json({ error: `Ten dowód ma już storno ${prev.doc_number}` }, { status: 400 })
      const bookingDate = String(body.booking_date)
      if (bookingDate < src.booking_date)
        return NextResponse.json(
          { error: 'Data storna nie może być wcześniejsza niż data księgowania dowodu' },
          { status: 400 },
        )
      const closed =
        (await ensureYearOpen(companyId!, Number(bookingDate.slice(0, 4)))) ??
        (await periodClosedError(companyId!, bookingDate))
      if (closed) return NextResponse.json({ error: closed }, { status: 400 })
      const entry = stornoEntry(
        {
          id: src.id,
          entry_no: src.entry_no,
          journal: src.journal,
          doc_number: src.doc_number,
          doc_date: src.doc_date,
          description: src.description,
          counterparty_nip: src.counterparty_nip,
          counterparty_name: src.counterparty_name,
          lines: (src.gl_lines ?? []).map((l: Record<string, unknown>) => ({
            ...l,
            amount: Number(l.amount),
          })) as GlEntryInput['lines'],
        },
        { kind, bookingDate, reason },
      )
      const r = await insertEntry(companyId!, entry, userId, 'reverse')
      if ('error' in r && r.error) return fail(r.error)
      return NextResponse.json({ ok: true, id: r.id, doc_number: entry.doc_number })
    }
    case 'close_month': {
      const month = String(body.month ?? '')
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return apiError(400, 'month_required')
      const { ready: pReady } = await loadPeriods(companyId!, Number(month.slice(0, 4)))
      if (!pReady) return NextResponse.json({ error: PERIODS_SQL }, { status: 409 })
      const yErr = await ensureYearOpen(companyId!, Number(month.slice(0, 4)))
      if (yErr) return NextResponse.json({ error: yErr }, { status: 400 })
      const { checks, entries } = await runMonthChecks(companyId!, month)
      const errs = blocking(checks)
      if (errs.length)
        return NextResponse.json(
          { error: `Nie można zamknąć miesiąca: ${errs.map(e => e.title).join('; ')}`, checks },
          { status: 400 },
        )
      const acks = (body.acknowledged ?? {}) as Record<string, string>
      const open = warnings(checks).filter(w => String(acks[w.code] ?? '').trim().length < 3)
      if (open.length)
        return NextResponse.json(
          { error: `Wyjaśnij ostrzeżenia (komentarz przy każdym): ${open.map(w => w.title).join('; ')}`, checks },
          { status: 400 },
        )
      const snap = await monthSnapshot(companyId!, month, entries)
      const acknowledged = warnings(checks).map(w => ({
        code: w.code,
        title: w.title,
        comment: String(acks[w.code]).trim().slice(0, 500),
      }))
      const { error: se } = await supabase.from('gl_period_snapshots').insert({
        company_id: companyId,
        period: month,
        rows: snap.rows,
        totals: snap.totals,
        checks,
        created_by: userId,
      })
      if (se) return fail(se)
      const { error: pe } = await supabase.from('gl_periods').upsert(
        {
          company_id: companyId,
          period: month,
          status: 'closed',
          closed_at: new Date().toISOString(),
          closed_by: userId,
          acknowledged,
        },
        { onConflict: 'company_id,period' },
      )
      if (pe) return fail(pe)
      return NextResponse.json({ ok: true, totals: snap.totals })
    }
    case 'reopen_month': {
      const month = String(body.month ?? '')
      const reason = String(body.reason ?? '').trim()
      if (!isChiefAccountantFor(g.access))
        return NextResponse.json(
          { error: 'Zamknięty miesiąc może ponownie otworzyć tylko główna księgowa' },
          { status: 403 },
        )
      if (reason.length < 5)
        return NextResponse.json(
          { error: 'Podaj powód ponownego otwarcia miesiąca (co najmniej 5 znaków)' },
          { status: 400 },
        )
      const yErr = await ensureYearOpen(companyId!, Number(month.slice(0, 4)))
      if (yErr) return NextResponse.json({ error: `${yErr}. Najpierw otwórz rok.` }, { status: 400 })
      const { error } = await supabase
        .from('gl_periods')
        .update({
          status: 'open',
          reopen_reason: reason.slice(0, 500),
          reopened_by: userId,
          reopened_at: new Date().toISOString(),
        })
        .eq('company_id', companyId!)
        .eq('period', month)
        .eq('status', 'closed')
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'close_year':
    case 'reopen_year': {
      const year = Number(body.year)
      if (!Number.isInteger(year)) return apiError(400, 'invalid_year')
      const reason = String(body.reason ?? '').trim()
      if (body.action === 'reopen_year') {
        if (!isChiefAccountantFor(g.access))
          return NextResponse.json(
            { error: 'Zamknięty rok może ponownie otworzyć tylko główna księgowa' },
            { status: 403 },
          )
        if (reason.length < 5)
          return NextResponse.json(
            { error: 'Podaj powód ponownego otwarcia roku (co najmniej 5 znaków)' },
            { status: 400 },
          )
      }
      await ensureYearOpen(companyId!, year)
      if (body.action === 'close_year') {
        const { count, error: bufferErr } = await supabase
          .from('gl_entries')
          .select('id', { count: 'exact', head: true })
          .eq('company_id', companyId!)
          .eq('year', year)
          .eq('status', 'buffer')
        // HEAD nie oddaje treści błędu: brak liczby też znaczy, że bufora nie sprawdzono (PERF-08)
        if (bufferErr || count === null)
          return NextResponse.json(
            { error: 'Nie udało się sprawdzić bufora. Rok nie został zamknięty – spróbuj ponownie za chwilę.' },
            { status: 503 },
          )
        if (count)
          return NextResponse.json(
            { error: `W buforze jest ${count} dowodów. Zaksięguj je albo usuń przed zamknięciem roku.` },
            { status: 400 },
          )
        // Miesiące z zapisami muszą być zamknięte (zestawienia zamrożone, kontrole przeszły)
        const { periods, ready: pReady } = await loadPeriods(companyId!, year)
        if (pReady) {
          const rows = await yearEntryMonths(companyId!, year)
          const withEntries = [...new Set(rows.map(r => String(r.booking_date).slice(0, 7)))].sort()
          const notClosed = withEntries.filter(p => periods.find(x => x.period === p)?.status !== 'closed')
          if (notClosed.length)
            return NextResponse.json(
              { error: `Najpierw zamknij miesiące: ${notClosed.join(', ')} (zakładka „Zamknięcie miesięcy”).` },
              { status: 400 },
            )
        }
      }
      const { error } = await supabase
        .from('gl_fiscal_years')
        .update(
          body.action === 'close_year'
            ? { status: 'closed', closed_at: new Date().toISOString(), closed_by: userId }
            : {
                status: 'open',
                closed_at: null,
                closed_by: null,
                reopen_reason: reason.slice(0, 500),
                reopened_by: userId,
                reopened_at: new Date().toISOString(),
              },
        )
        .eq('company_id', companyId!)
        .eq('year', year)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    default:
      return apiError(400, 'unknown_action')
  }
}
