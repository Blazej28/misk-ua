import { NextRequest, NextResponse } from 'next/server'
import {
  companyIdsWithPermission,
  companyIdsWithView,
  jsonError,
  requireCompanyAccess,
  requireUser,
} from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { listFlowItems } from '@/lib/documents/flow-server'
import { hiddenHrDocumentIds, hiddenHrDocumentIdsIn } from '@/lib/documents/hr-only'
import { FLOW_TEXTS } from '@/lib/documents/flow-texts'
import { countByStatus, isFlowReviewer, OPEN_FLOW_STATUSES, isFlowStatus, type FlowItem } from '@/lib/documents/flow'

export const dynamic = 'force-dynamic'

const PAGE = 500

/**
 * GET /api/documents/inbox?companyId=… – „Wszystkie dokumenty”: dokumenty firmy ze wszystkich źródeł
 * (panel WWW, WhatsApp, e-mail – tabela documents) i faktury zakupu z KSeF, z jednym statusem.
 * GET /api/documents/inbox?scope=mine – to samo dla wszystkich firm, w których osoba jest członkiem
 * i widzi dokumenty (księgowa: jej klienci). Filtry: status=open|all|<status>, source=<źródło>.
 */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const scope = sp.get('scope') === 'mine' ? 'mine' : 'company'
  let companyIds: string[]
  let ksefCompanyIds: string[]
  let ownerOnly: string | null = null
  let reviewer = false
  // Listy płac i akta tylko z Kadrami, tak samo jak w „Moje dokumenty”
  let hiddenIn: (ids: string[]) => Promise<Set<string>>

  if (scope === 'company') {
    const g = await requireCompanyAccess(sp.get('companyId'), { view: 'documents', ownOnly: true })
    if (g.error) return g.error
    companyIds = [sp.get('companyId')!]
    ksefCompanyIds = g.access.isSuperAdmin || canView(g.access.role, g.access.permissions, 'invoices') ? companyIds : []
    if (g.access.ownOnly) ownerOnly = g.access.user.id
    reviewer = isFlowReviewer(g.access.role, g.access.isSuperAdmin)
    hiddenIn = () => hiddenHrDocumentIds(g.access, companyIds[0])
  } else {
    const u = await requireUser()
    if (u.error) return u.error
    // Tylko firmy z członkostwem – także superadmin nie miesza tu cudzych firm
    companyIds = (await companyIdsWithView(u.user, 'documents', { membersOnly: true })) ?? []
    ksefCompanyIds = (await companyIdsWithView(u.user, 'invoices', { membersOnly: true })) ?? []
    const { createServiceRoleClient } = await import('@/lib/supabase/server')
    const { data } = await createServiceRoleClient()
      .from('company_users')
      .select('role')
      .eq('user_id', u.user.id)
      .in('role', ['accountant', 'accountant_admin'])
      .limit(1)
    hiddenIn = async ids => {
      const withHr = await companyIdsWithPermission(u.user.id, 'hr')
      return hiddenHrDocumentIdsIn(
        u.user.id,
        ids.filter(id => !withHr.has(id)),
      )
    }
    reviewer = u.user.role === 'super_admin' || (data ?? []).length > 0
  }

  try {
    const { items: all, truncated } = await listFlowItems({ companyIds, ksefCompanyIds, ownerOnly })
    const hidden = await hiddenIn([...new Set(all.filter(i => i.kind === 'document').map(i => i.company_id))])
    const items = all.filter(i => i.kind !== 'document' || !hidden.has(i.id))
    const source = sp.get('source')
    const bySource = source && source !== 'all' ? items.filter(i => i.source === source) : items
    const counts = countByStatus(bySource)
    const status = sp.get('status') ?? 'open'
    const filtered: FlowItem[] =
      status === 'all'
        ? bySource
        : status === 'open'
          ? bySource.filter(i => OPEN_FLOW_STATUSES.includes(i.status))
          : isFlowStatus(status)
            ? bySource.filter(i => i.status === status)
            : bySource
    return NextResponse.json(
      { items: filtered.slice(0, PAGE), counts, truncated: truncated || filtered.length > PAGE, reviewer },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    console.error('[documents/inbox]', (e as Error).message)
    return jsonError(500, FLOW_TEXTS.loadError)
  }
}
