import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { ensureYearOpen, insertEntry } from '@/lib/gl/store'
import { periodClosedError } from '@/lib/gl/periods-server'
import { FX_ACCOUNTS, fxValuationEntries } from '@/lib/gl/fx-valuation'
import { loadFxValuation } from '@/lib/gl/fx-valuation-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const yearOf = (v: unknown) => {
  const y = Number(v)
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null
}

async function booked(companyId: string, year: number) {
  const { data, error } = await createServiceRoleClient()
    .from('gl_entries')
    .select('id, source_key, status')
    .eq('company_id', companyId)
    .in('source_key', [`fx-val:${year}`, `fx-val-rev:${year}`])
  // Pusta lista = „wyceny jeszcze nie ma”, więc przy błędzie wycena zaksięgowałaby się drugi raz
  if (error) throw new Error(error.message)
  return data ?? []
}

/** GET ?company_id&year — nierozliczone faktury walutowe na 31.12 i różnice z wyceny po kursie NBP. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = yearOf(sp.get('year'))
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!year) return apiError(400, 'invalid_year')
  try {
    const [v, entries] = await Promise.all([loadFxValuation(companyId!, year), booked(companyId!, year)])
    return NextResponse.json({ ...v, booked: entries, canEdit: isAccountantFor(g.access) })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST { company_id, year } — dowód PK wyceny na 31.12 i dowód odwrotny na 1.01 (do bufora dziennika). */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const year = yearOf(body.year)
  if (!year) return apiError(400, 'invalid_year')
  try {
    if ((await booked(companyId!, year)).some(e => e.source_key === `fx-val:${year}`))
      return NextResponse.json(
        { error: `Wycena za ${year} jest już w dzienniku. Usuń ją z bufora, żeby policzyć od nowa.` },
        { status: 400 },
      )
    const closed =
      (await ensureYearOpen(companyId!, year)) ??
      (await periodClosedError(companyId!, `${year}-12-31`)) ??
      (await ensureYearOpen(companyId!, year + 1)) ??
      (await periodClosedError(companyId!, `${year + 1}-01-01`))
    if (closed) return NextResponse.json({ error: closed }, { status: 400 })
    const { rows } = await loadFxValuation(companyId!, year)
    const entries = fxValuationEntries(rows, year)
    if (!entries.length) return NextResponse.json({ error: 'Brak różnic z wyceny do zaksięgowania' }, { status: 400 })
    const supabase = createServiceRoleClient()
    await supabase.from('gl_accounts').upsert(
      FX_ACCOUNTS.map(a => ({ company_id: companyId, settlement: false, ...a })),
      { onConflict: 'company_id,number', ignoreDuplicates: true },
    )
    const ids: string[] = []
    for (const e of entries) {
      const r = await insertEntry(companyId!, e, g.access.user.id, 'fx_valuation')
      if ('error' in r && r.error) return NextResponse.json({ error: r.error.message }, { status: 500 })
      if ('id' in r && r.id) ids.push(r.id)
    }
    return NextResponse.json({ ok: true, added: ids.length })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
