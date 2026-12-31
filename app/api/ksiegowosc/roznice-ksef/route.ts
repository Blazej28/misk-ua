import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { glClient } from '@/lib/gl/db'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { compareKsefBooks, correctionEntry, fixedLines } from '@/lib/gl/ksef-diff'
import { ensureYearOpen, insertEntry } from '@/lib/gl/store'
import { ensureKsefExchangeRates } from '@/lib/ksef/exchange-rates'
import { loadKsefDiffInput } from '@/lib/gl/ksef-diff-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/** GET /api/ksiegowosc/roznice-ksef?company_id&month=YYYY-MM — różnice faktur (KSeF i aplikacja) i dowodów w dzienniku. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const month = String(sp.get('month') ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!/^\d{4}-\d{2}$/.test(month)) return apiError(400, 'month_required')
  try {
    const { proposals, booked, docs } = await loadKsefDiffInput(companyId!, month)
    const rows = compareKsefBooks(proposals, [...booked.values()], docs)
    const checked = proposals.filter(p => p.source_key && /^(sale|ksefs|ksefz):/.test(p.source_key)).length
    return NextResponse.json({ rows, checked, canEdit: isAccountantFor(g.access) })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST { company_id, month, source_key? } — „Popraw” jedną różnicę albo wszystkie z miesiąca (bez source_key). */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const month = String(body.month ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  if (!/^\d{4}-\d{2}$/.test(month)) return apiError(400, 'month_required')
  const closed = await ensureYearOpen(companyId!, Number(month.slice(0, 4)))
  if (closed) return NextResponse.json({ error: closed }, { status: 400 })
  const supabase = glClient(g.access.user.id, 'roznice_ksef')
  const only: string | null = typeof body.source_key === 'string' ? body.source_key : null
  try {
    let state = await loadKsefDiffInput(companyId!, month)
    let rows = compareKsefBooks(state.proposals, [...state.booked.values()], state.docs).filter(
      r => r.fix && (!only || r.source_key === only),
    )
    if (rows.some(r => r.kind === 'currency')) {
      await ensureKsefExchangeRates(companyId!)
      state = await loadKsefDiffInput(companyId!, month)
      rows = compareKsefBooks(state.proposals, [...state.booked.values()], state.docs).filter(
        r => r.fix && (!only || r.source_key === only),
      )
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
        const res = await insertEntry(companyId!, p, userId, 'roznice_ksef')
        if ('error' in res && res.error) throw new Error(res.error.message)
        fixed++
        continue
      }
      const entry = state.booked.get(r.source_key)!
      if (entry.status === 'buffer') {
        const lines = fixedLines(p, entry)
        const { error: de } = await supabase
          .from('gl_lines')
          .delete()
          .eq('entry_id', entry.id)
          .eq('company_id', companyId!)
        if (de) throw new Error(de.message)
        const { error: ie } = await supabase.from('gl_lines').insert(
          lines.map(l => ({
            company_id: companyId,
            entry_id: entry.id,
            account_number: l.account_number,
            side: l.side,
            amount: Math.round(l.amount * 100) / 100,
            description: l.description || null,
            counterparty_nip: l.counterparty_nip || null,
            counterparty_name: l.counterparty_name || null,
            settlement_doc: l.settlement_doc || null,
            due_date: l.due_date || null,
          })),
        )
        if (ie) throw new Error(ie.message)
        await supabase.from('gl_entries').update({ updated_at: new Date().toISOString() }).eq('id', entry.id)
        fixed++
      } else {
        const kor = correctionEntry(p, entry, p.booking_date)
        if (!kor) continue
        const res = await insertEntry(companyId!, kor, userId, 'roznice_ksef')
        if ('error' in res && res.error) throw new Error(res.error.message)
        fixed++
      }
    }
    return NextResponse.json({ ok: true, fixed, skipped })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
