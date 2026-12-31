import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { canActOnStep, matchPath, type ApprovalTarget } from '@/lib/approvals/core'
import {
  APPROVAL_KIND,
  APPROVAL_TABLE,
  cancelApproval,
  decide,
  loadInvoice,
  loadPath,
  loadPaths,
  startApproval,
  userNames,
} from '@/lib/approvals/server'

export const dynamic = 'force-dynamic'

function target(t: string): ApprovalTarget | null {
  return t === 'ksef' || t === 'sale' ? t : null
}

/**
 * Wysłanie faktury sprzedaży do akceptacji otwiera ją do zmian (invoiceEditable: „czeka na akceptację”). Faktury,
 * która już wyszła do nabywcy e-mailem albo była zaakceptowana, nie wolno tak otworzyć – zmiany tylko korektą albo
 * anulowaniem (obejście). null = można wysłać do akceptacji, inaczej komunikat.
 */
async function saleStartBlocked(id: string): Promise<string | null> {
  const { data } = await createServiceRoleClient()
    .from('sales_invoices')
    .select('status, approval_status, last_emailed_at')
    .eq('id', id)
    .maybeSingle()
  const inv = data as { status?: string; approval_status?: string | null; last_emailed_at?: string | null } | null
  if (inv?.status !== 'issued') return null
  if (inv.last_emailed_at || inv.approval_status === 'approved')
    return 'Ta faktura została już wysłana nabywcy albo zaakceptowana – nie wysyła się jej ponownie do akceptacji. Zmiany wprowadź fakturą korygującą albo anuluj fakturę.'
  return null
}

async function access(t: ApprovalTarget, id: string, write = false) {
  return requireRowCompanyAccess(APPROVAL_TABLE[t], id, { view: 'accounting', write })
}

/** GET /api/approvals/ksef|sale/[id] – stan akceptacji faktury, etapy z osobami i historia. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params
  const t = target(type)
  if (!t) return NextResponse.json({ error: 'Zły typ' }, { status: 400 })
  const g = await access(t, id)
  if (g.error) return g.error
  const inv = await loadInvoice(t, id)
  if (!inv) return apiError(404, 'not_found')
  const isAdmin = g.access.isSuperAdmin || isTeamAdminRole(g.access.role)
  const [path, paths, { data: events }] = await Promise.all([
    loadPath(inv.approval_path_id),
    loadPaths(inv.company_id, APPROVAL_KIND[t]),
    createServiceRoleClient()
      .from('approval_events')
      .select('id, step, action, user_name, note, created_at')
      .eq('target_type', t)
      .eq('target_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  const suggested = inv.approval_status === 'pending' ? null : matchPath(paths, inv)
  const names = await userNames(
    [...(path?.steps ?? []), ...(suggested?.steps ?? [])].flatMap(s => s.approver_ids),
    inv.company_id,
  )
  const withNames = (p: typeof path) =>
    p
      ? {
          id: p.id,
          name: p.name,
          steps: p.steps.map(s => ({ name: s.name, approvers: s.approver_ids.map(a => names[a] ?? 'Użytkownik') })),
        }
      : null
  const perm = t === 'ksef' ? 'documents' : 'invoices'
  return NextResponse.json({
    status: inv.approval_status,
    step: inv.approval_step,
    path: withNames(path),
    suggested_path: withNames(suggested),
    has_paths: paths.some(p => p.active && p.steps.length),
    events: events ?? [],
    can_act: inv.approval_status === 'pending' && canActOnStep(path, inv.approval_step, g.access.user.id, isAdmin),
    acting_as_admin:
      inv.approval_status === 'pending' &&
      !!path &&
      !canActOnStep(path, inv.approval_step, g.access.user.id, false) &&
      isAdmin,
    can_start:
      inv.approval_status !== 'pending' &&
      !!suggested &&
      g.access.permissions.includes(perm) &&
      !(t === 'sale' && (await saleStartBlocked(id))),
    can_cancel: isAdmin && !!inv.approval_status,
  })
}

/** POST /api/approvals/ksef|sale/[id] – body: { action: 'approve'|'reject'|'start'|'cancel', note? } */
export async function POST(request: NextRequest, { params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params
  const t = target(type)
  if (!t) return NextResponse.json({ error: 'Zły typ' }, { status: 400 })
  const b = (await request.json().catch(() => ({}))) as { action?: string; note?: string }
  // Akceptować może też osoba z rolą podglądu wskazana w ścieżce; wysłanie i cofnięcie akceptacji to zmiana danych
  const g = await access(t, id, b.action !== 'approve' && b.action !== 'reject')
  if (g.error) return g.error
  const inv = await loadInvoice(t, id)
  if (!inv) return apiError(404, 'not_found')
  const user = { id: g.access.user.id, name: g.access.user.name || g.access.user.email }
  const isAdmin = g.access.isSuperAdmin || isTeamAdminRole(g.access.role)

  if (b.action === 'approve' || b.action === 'reject') {
    if (inv.approval_status !== 'pending')
      return NextResponse.json({ error: 'Ta faktura nie czeka na akceptację' }, { status: 400 })
    const path = await loadPath(inv.approval_path_id)
    if (!path || !canActOnStep(path, inv.approval_step, user.id, isAdmin))
      return NextResponse.json({ error: 'Nie jesteś osobą akceptującą na tym etapie' }, { status: 403 })
    if (b.action === 'reject' && !String(b.note ?? '').trim())
      return NextResponse.json({ error: 'Wpisz powód odrzucenia' }, { status: 400 })
    const r = await decide(t, inv, path, b.action, user, b.note)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 409 })
    return NextResponse.json(r)
  }
  if (b.action === 'start') {
    if (!g.access.permissions.includes(t === 'ksef' ? 'documents' : 'invoices')) return apiError(403, 'no_permission')
    if (inv.approval_status === 'pending')
      return NextResponse.json({ error: 'Faktura już czeka na akceptację' }, { status: 400 })
    const blocked = t === 'sale' ? await saleStartBlocked(id) : null
    if (blocked) return NextResponse.json({ error: blocked }, { status: 409 })
    const path = matchPath(await loadPaths(inv.company_id, APPROVAL_KIND[t]), inv)
    if (!path)
      return NextResponse.json({ error: 'Żadna ścieżka akceptacji nie pasuje do tej faktury' }, { status: 400 })
    await startApproval(t, inv, path, user)
    return NextResponse.json({ ok: true, message: `Wysłano do akceptacji: ${path.name}` })
  }
  if (b.action === 'cancel') {
    if (!isAdmin)
      return NextResponse.json({ error: 'Akceptację anuluje Właściciel albo Administrator' }, { status: 403 })
    await cancelApproval(t, inv, user)
    return NextResponse.json({ ok: true, message: 'Anulowano akceptację' })
  }
  return apiError(400, 'unknown_operation')
}
