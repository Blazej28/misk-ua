import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { proposeEntries, type GlLineInput } from '@/lib/gl/auto'
import { compareKsefBooks, correctionEntry, fixedLines, type BookedEntry, type KsefDocInfo } from '@/lib/gl/ksef-diff'
import { ensureYearOpen, insertEntry } from '@/lib/gl/store'
import { ensureKsefExchangeRates } from '@/lib/ksef/exchange-rates'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const num = (v: unknown) => (v == null ? null : Number(v))

async function load(companyId: string, month: string) {
  const supabase = createServiceRoleClient()
  const proposals = await proposeEntries(companyId, month)
  const keys = proposals.map(p => p.source_key).filter((k): k is string => !!k && /^(sale|ksefs|ksefz):/.test(k))
  const booked = new Map<string, BookedEntry>()
  const docs: KsefDocInfo[] = []
  if (keys.length) {
    const sel = 'id, status, source_key, doc_number, gl_lines(account_number, side, amount)'
    const data: unknown[] = []
    const queries = []
    for (let i = 0; i < keys.length; i += 150) queries.push(supabase.from('gl_entries').select(sel).eq('company_id', companyId).in('source_key', keys.slice(i, i + 150)))
    queries.push(supabase.from('gl_entries').select(sel).eq('company_id', companyId).like('source_key', 'kor:%').limit(5000))
    for (const q of await Promise.all(queries)) {
      if (q.error && !isMissingTable(q.error)) throw new Error(q.error.message)
      data.push(...(q.data ?? []))
    }
    const rows = data as { id: string; status: 'buffer' | 'posted'; source_key: string; doc_number: string; gl_lines: GlLineInput[] }[]
    for (const r of rows) if (!r.source_key.startsWith('kor:')) booked.set(r.source_key, { id: r.id, status: r.status, source_key: r.source_key, doc_number: r.doc_number, lines: (r.gl_lines ?? []).map(l => ({ ...l, amount: Number(l.amount) })) })
    // korekty PK zrobione wcześniej przyciskiem „Popraw” liczą się razem z dowodem
    for (const r of rows) {
      const m = /^kor:(.+):\d+$/.exec(r.source_key)
      const b = m && booked.get(m[1])
      if (b) b.lines.push(...(r.gl_lines ?? []).map(l => ({ ...l, amount: Number(l.amount) })))
    }
    const ksefIds = keys.filter(k => k.startsWith('ksef')).map(k => k.split(':')[1])
    for (let i = 0; i < ksefIds.length; i += 300) {
      const { data: k } = await supabase.from('ksef_imported_invoices').select('id, subject_type, currency, exchange_rate, net_amount, vat_amount, gross_amount').in('id', ksefIds.slice(i, i + 300))
      for (const d of k ?? []) docs.push({ source_key: `${d.subject_type === 'Subject1' ? 'ksefs' : 'ksefz'}:${d.id}`, currency: d.currency, exchange_rate: num(d.exchange_rate), net: num(d.net_amount), vat: num(d.vat_amount), gross: num(d.gross_amount) })
    }
  }
  return { proposals, booked, docs }
}

/** GET /api/ksiegowosc/roznice-ksef?company_id&month=YYYY-MM — różnice faktur (KSeF i aplikacja) i dowodów w dzienniku. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const month = String(sp.get('month') ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'Podaj miesiąc' }, { status: 400 })
  try {
    const { proposals, booked, docs } = await load(companyId!, month)
    const rows = compareKsefBooks(proposals, [...booked.values()], docs)
    const checked = proposals.filter(p => p.source_key && /^(sale|ksefs|ksefz):/.test(p.source_key)).length
    return NextResponse.json({ rows, checked, canEdit: isAccountantFor(g.access) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/** POST { company_id, month, source_key? } — „Popraw” jedną różnicę albo wszystkie z miesiąca (bez source_key). */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const month = String(body.month ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Księgi prowadzi księgowa' }, { status: 403 })
  if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'Podaj miesiąc' }, { status: 400 })
  const closed = await ensureYearOpen(companyId!, Number(month.slice(0, 4)))
  if (closed) return NextResponse.json({ error: closed }, { status: 400 })
  const supabase = createServiceRoleClient()
  const only: string | null = typeof body.source_key === 'string' ? body.source_key : null
  try {
    let state = await load(companyId!, month)
    let rows = compareKsefBooks(state.proposals, [...state.booked.values()], state.docs).filter(r => r.fix && (!only || r.source_key === only))
    if (rows.some(r => r.kind === 'currency')) {
      await ensureKsefExchangeRates(companyId!)
      state = await load(companyId!, month)
      rows = compareKsefBooks(state.proposals, [...state.booked.values()], state.docs).filter(r => r.fix && (!only || r.source_key === only))
    }
    const byKey = new Map(state.proposals.map(p => [p.source_key, p]))
    let fixed = 0
    const skipped: string[] = []
    for (const r of rows) {
      const p = byKey.get(r.source_key)
      if (!p) continue
      if (r.kind === 'currency') {
        skipped.push(`${r.doc_number}: brak kursu NBP`)
        continue
      }
      const userId = g.access.user.id
      if (r.kind === 'missing') {
        const res = await insertEntry(companyId!, p, userId)
        if ('error' in res && res.error) throw new Error(res.error.message)
        fixed++
        continue
      }
      const entry = state.booked.get(r.source_key)!
      if (entry.status === 'buffer') {
        const lines = fixedLines(p, entry)
        const { error: de } = await supabase.from('gl_lines').delete().eq('entry_id', entry.id).eq('company_id', companyId!)
        if (de) throw new Error(de.message)
        const { error: ie } = await supabase.from('gl_lines').insert(
          lines.map(l => ({ company_id: companyId, entry_id: entry.id, account_number: l.account_number, side: l.side, amount: Math.round(l.amount * 100) / 100, description: l.description || null, counterparty_nip: l.counterparty_nip || null, counterparty_name: l.counterparty_name || null, settlement_doc: l.settlement_doc || null, due_date: l.due_date || null })),
        )
        if (ie) throw new Error(ie.message)
        await supabase.from('gl_entries').update({ updated_at: new Date().toISOString() }).eq('id', entry.id)
        fixed++
      } else {
        const kor = correctionEntry(p, entry, p.booking_date)
        if (!kor) continue
        const res = await insertEntry(companyId!, kor, userId)
        if ('error' in res && res.error) throw new Error(res.error.message)
        fixed++
      }
    }
    return NextResponse.json({ ok: true, fixed, skipped })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
