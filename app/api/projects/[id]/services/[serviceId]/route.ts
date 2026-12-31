import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { serviceFields } from '@/lib/it-projects/core'
import {
  apiKeyColumns,
  canManageSecrets,
  fillFixedCosts,
  loadService,
  syncService,
  toServiceView,
  type ServiceRow,
} from '@/lib/it-projects/server'
import { demoOutboundBlocked } from '@/lib/demo/outbound'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Params = { params: Promise<{ id: string; serviceId: string }> }

/**
 * PATCH /api/projects/[id]/services/[serviceId] — zmiana usługi. Pusty api_key = klucz bez zmian.
 * Zapisany klucz działa tylko z portalem i kontem, do którego go podano: po ich zmianie trzeba wkleić nowy.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, serviceId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = serviceFields({ ...s, ...body })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  const auto = r.fields.cost_mode === 'auto'
  try {
    const key = auto ? apiKeyColumns(body.api_key) : null
    const connectionChanged =
      r.fields.provider !== s.provider ||
      r.fields.cost_mode !== s.cost_mode ||
      JSON.stringify(r.fields.config) !== JSON.stringify(serviceConfigOf(s))
    if (auto && (key || connectionChanged)) {
      if (await demoOutboundBlocked(s.company_id))
        return NextResponse.json({ error: 'W demo nie łączymy się z prawdziwymi kontami' }, { status: 403 })
      if (!(await canManageSecrets(s.company_id, g.access)))
        return NextResponse.json(
          { error: 'Połączenie z portalem zmienia tylko właściciel albo administrator firmy' },
          { status: 403 },
        )
    }
    const sameLogin = r.fields.provider === s.provider && r.fields.config.account === s.config?.account
    if (auto && !key && !(s.api_key_enc && sameLogin))
      return NextResponse.json({ error: 'Wklej klucz do pobierania kosztów' }, { status: 400 })
    const { data, error } = await createServiceRoleClient()
      .from('project_services')
      .update({
        ...r.fields,
        // Wyłączone pobieranie: klucz znika z bazy
        ...(auto ? key : { api_key_enc: null, api_key_hint: null, last_sync_at: null, last_sync_error: null }),
        updated_at: new Date().toISOString(),
      })
      .eq('id', s.id)
      .select('*')
      .single()
    if (error) return dbError(error.message)
    const row = data as ServiceRow
    await fillFixedCosts(row, g.user.id, true)
    const sync = auto && row.status === 'active' && (key || connectionChanged) ? await syncService(row, true) : null
    return NextResponse.json({ service: toServiceView(row), sync })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** Zapisana konfiguracja w tej samej postaci co z formularza (do porównania). */
function serviceConfigOf(s: ServiceRow) {
  const r = serviceFields({ ...s })
  return 'fields' in r ? r.fields.config : {}
}

/** DELETE …/services/[serviceId] — usuwa usługę razem z kosztami i kluczami. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, serviceId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const db = createServiceRoleClient()
  // Klucze i hasła kasuje tylko ten, kto może je zobaczyć
  if (!(await canManageSecrets(s.company_id, g.access))) {
    const { data } = await db.from('project_service_secrets').select('id').eq('service_id', s.id).limit(1)
    if (s.api_key_enc || data?.length)
      return NextResponse.json(
        { error: 'Ta usługa ma zapisane klucze. Usunie ją właściciel albo administrator firmy.' },
        { status: 403 },
      )
  }
  const { error } = await db.from('project_services').delete().eq('id', s.id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
