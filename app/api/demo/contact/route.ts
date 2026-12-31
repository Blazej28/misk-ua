import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { requireDemoUser } from '@/lib/demo/api'
import {
  CALL_TIMES,
  contactPatch,
  lastNeeds,
  parseContactRequest,
  shouldAskForContact,
  type LeadRow,
} from '@/lib/demo/contact'
import { isDemoKind } from '@/lib/demo/kinds'
import { notifyDemoLead } from '@/lib/demo/notify'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ success: false, error }, { status, headers: NO_STORE })

/** Lead osoby zalogowanej w demo (najnowszy). */
async function ownLead(userId: string) {
  return createServiceRoleClient()
    .from('demo_leads')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
}

/** GET /api/demo/contact – czy samo pokazać okienko „Porozmawiajmy o Twojej firmie” i opis potrzeb, który już mamy. */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const g = await requireDemoUser(u.user.id)
  if ('error' in g) return g.error
  const { data } = await ownLead(g.userId)
  const lead = data as LeadRow | null
  return NextResponse.json(
    { success: true, available: !!lead, ask: shouldAskForContact(lead), needs: lastNeeds(lead) },
    { headers: NO_STORE },
  )
}

/**
 * POST /api/demo/contact { contact, name?, needs?, callTime?, consent: true }
 * Prośba o rozmowę z demo: kontakt i opis potrzeb zapisujemy w leadzie tej osoby (Panel superadmina → Leady z demo)
 * i wysyłamy e-mail do zespołu MiSK. Kontakt nie trafia do konta demo (I-01).
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const g = await requireDemoUser(u.user.id)
  if ('error' in g) return g.error
  const r = parseContactRequest((await request.json().catch(() => null)) as Record<string, unknown> | null)
  if ('error' in r) return err(400, r.error)
  if (await keyRateLimited('demo-contact', g.userId, 5, 60 * 60 * 1000))
    return err(429, 'Mamy już Twój kontakt. Odezwiemy się wkrótce.')

  const { data, error } = await ownLead(g.userId)
  const lead = data as LeadRow | null
  if (error || !lead) return err(503, 'Nie udało się zapisać kontaktu. Spróbuj ponownie za chwilę.')
  const patch = contactPatch(lead, r, new Date().toISOString())
  const { error: saveError } = await createServiceRoleClient().from('demo_leads').update(patch).eq('id', lead.id)
  if (saveError) {
    console.error('[demo/contact]', saveError.message)
    return err(500, 'Nie udało się zapisać kontaktu. Spróbuj ponownie za chwilę.')
  }

  after(() =>
    notifyDemoLead({
      name: patch.name as string,
      email: r.email ?? (lead.email || '—'),
      phone: r.phone ?? lead.phone,
      companyName: null,
      kind: isDemoKind(lead.demo_kind) ? lead.demo_kind : 'tov',
      needs: r.needs || lastNeeds(lead) || null,
      callTime: CALL_TIMES[r.callTime],
    }).catch(e => console.error('[demo/contact] notify:', (e as Error).message)),
  )
  return NextResponse.json({ success: true }, { headers: NO_STORE })
}
