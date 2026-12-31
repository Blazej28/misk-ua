import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { monthRange } from '@/lib/months'
import { officeCompanies } from '@/lib/office/server'
import { officeContext } from '@/lib/office/time-server'
import { officeRows, officeView } from '@/lib/office/office-rows'
import { countsByCompany, documentsTotal, feePerDocument, sanitizeHidden } from '@/lib/office/counters-core'
import { rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
type FeeRow = {
  company_id: string
  monthly_fee: number | null
  office_key: string
  updated_by: string | null
  updated_at: string
}
const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ error: safeErrorText(error) }, { status, headers: NO_STORE })

/**
 * GET /api/office/counters?month=YYYY-MM&office=<firma biura> – liczniki dokumentów każdego klienta biura w miesiącu
 * (faktury, zapisy w księgach, pracownicy, deklaracje…) i lista liczników ukrytych przez tę osobę.
 * Właściciel biura dostaje też opłatę miesięczną i opłatę na dokument.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return err(400, 'Nieprawidłowy okres')
  const { from, to } = monthRange(month)
  const supabase = createServiceRoleClient()
  const [allCompanies, { owner, office }, settings] = await Promise.all([
    officeCompanies(u.scope).catch(() => []),
    officeContext(u.user, u.scope, request.nextUrl.searchParams.get('office')),
    supabase.from('office_time_settings').select('hidden_counters').eq('user_id', u.user.id).maybeSingle(),
  ])
  // Firma biura (wybrana przez osobę) to nie klient. Inne firmy, w których jest Właścicielem, zostają:
  // księgowa, która dodała klienta w „Moi klienci”, jest też Właścicielem firmy klienta.
  const companies = allCompanies.filter(c => c.id !== office)
  const ids = companies.map(c => c.id)
  const hidden = sanitizeHidden(settings.data?.hidden_counters)
  if (!ids.length) return NextResponse.json({ month, hidden, can_see_fee: owner, clients: [] }, { headers: NO_STORE })

  const [counts, fees] = await Promise.all([
    supabase.rpc('office_document_counters', { company_ids: ids, d_from: from, d_to: to }),
    owner
      ? rowsIn(
          ids,
          part =>
            supabase
              .from('office_client_settings')
              .select('company_id, monthly_fee, office_key, updated_by, updated_at')
              .in('company_id', part),
          { key: ['company_id', 'office_key'] },
        )
      : Promise.resolve({ data: [] as FeeRow[], error: null }),
  ])
  if (counts.error) return err(500, counts.error.message)
  if (fees.error) return err(500, fees.error.message)
  // Klient dwóch biur: opłata tego biura
  const myFees = owner
    ? await officeRows(
        await officeView(u.user.id, ids, { requested: office, all: u.scope === null }),
        fees.data as FeeRow[] | null,
        f => f.company_id,
      )
    : []
  const byCompany = countsByCompany(ids, (counts.data ?? []) as { company_id: string; counter: string; n: number }[])
  const feeOf = new Map(myFees.map(f => [f.company_id, f.monthly_fee == null ? null : Number(f.monthly_fee)]))
  const clients = companies
    .map(c => {
      const fee = owner ? (feeOf.get(c.id) ?? null) : null
      const documents = documentsTotal(byCompany[c.id])
      return {
        company_id: c.id,
        name: c.name,
        nip: c.nip,
        tax_form: c.tax_form,
        counts: byCompany[c.id],
        documents,
        fee,
        fee_per_document: feePerDocument(fee, documents),
      }
    })
    .sort((a, b) => b.documents - a.documents || a.name.localeCompare(b.name, 'pl'))
  return NextResponse.json({ month, hidden, can_see_fee: owner, clients }, { headers: NO_STORE })
}

/** POST { hidden: string[] } – zapamiętuje, które liczniki ta osoba ukryła. */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const hidden = sanitizeHidden(body.hidden)
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('office_time_settings')
    .upsert(
      { user_id: u.user.id, hidden_counters: hidden, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    )
  if (error) return err(500, error.message)
  return NextResponse.json({ ok: true, hidden })
}
