import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { officeContext } from '@/lib/office/time-server'
import { billingSpecView, createDraftFromSpec } from '@/lib/office/billing-spec-server'
import { featureOn } from '@/lib/feature-flags/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ error: safeErrorText(error) }, { status, headers: NO_STORE })
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** Właściciel / Administrator firmy biura z dostępem do klienta i włączonym nowym ekranem. */
async function guard(office: string, client: string) {
  const u = await requireAccountantPanel()
  if (u.error) return { error: u.error }
  if (!(await featureOn(u.user, 'office_billing_v2')))
    return { error: err(403, 'Specyfikacja faktury biura nie jest włączona na tym koncie') }
  if (!office) return { error: err(400, 'Wybierz firmę biura') }
  if (!client || client === office) return { error: err(400, 'Biuro nie wystawia faktury samo sobie') }
  if (u.scope !== null && !u.scope.includes(client)) return { error: err(403, 'Brak dostępu do firmy-klienta') }
  const ctx = await officeContext(u.user, u.scope, office)
  if (ctx.office !== office)
    return { error: err(403, 'Faktury biura wystawia Właściciel albo Administrator firmy biura') }
  return { user: u.user }
}

/** GET ?office=&client=&service=&month=RRRR-MM — specyfikacja faktury za okres: zapisana przy fakturze albo podgląd. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const office = sp.get('office') ?? ''
  const client = sp.get('client') ?? ''
  const g = await guard(office, client)
  if (g.error) return g.error
  const month = sp.get('month')
  if (month && !MONTH.test(month)) return err(400, 'Nieprawidłowy okres')
  try {
    return NextResponse.json(await billingSpecView(office, client, { service: sp.get('service'), month }), {
      headers: NO_STORE,
    })
  } catch (e) {
    return err(500, (e as Error).message)
  }
}

/**
 * POST { office, client, service, month, hash, decision? } — szkic faktury z obejrzanej specyfikacji. Nic nie wysyła.
 * 409: `changed` – dane zmieniły się od podglądu, `conflict` – inna faktura za ten okres (decision: 'skip' | 'separate').
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const text = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  const g = await guard(text('office'), text('client'))
  if (g.error) return g.error
  const c = await guardCompany(text('office'), 'invoices', undefined, 'recurring', true)
  if (c.error) return c.error
  if (!MONTH.test(text('month')) || !text('service') || !text('hash')) return err(400, 'Odśwież specyfikację')
  try {
    const decision = b.decision === 'skip' || b.decision === 'separate' ? b.decision : undefined
    const r = await createDraftFromSpec(text('office'), text('client'), {
      service: text('service'),
      month: text('month'),
      hash: text('hash'),
      userId: c.user.id,
      decision,
    })
    if (r.invoiceId || r.skipped) return NextResponse.json(r, { headers: NO_STORE })
    return NextResponse.json(
      { error: safeErrorText(r.error ?? 'Nie udało się utworzyć szkicu'), changed: r.changed, conflict: r.conflict },
      { status: r.changed || r.conflict ? 409 : 400, headers: NO_STORE },
    )
  } catch (e) {
    return err(500, (e as Error).message)
  }
}
