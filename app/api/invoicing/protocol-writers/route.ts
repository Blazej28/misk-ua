import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { appBaseUrl } from '@/lib/invoicing/invoice-email'
import { cleanWriterDefaults } from '@/lib/invoicing/site-protocols'
import {
  applySoleWriter,
  companyProjectList,
  setWriterProjects,
  writerProjects,
} from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** GET /api/invoicing/protocol-writers?company_id=… — protokolanci firmy z przypisanymi projektami, projekty firmy i prośby o dostęp. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, 'invoices', undefined, 'site_protocols')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('protocol_writers')
    .select('id, name, email, defaults, status, token, created_at, accepted_at, users(email, name)')
    .eq('company_id', companyId!)
    .neq('status', 'revoked')
    .order('created_at', { ascending: false })
  if (error) return dbError(error.message)
  const base = appBaseUrl(request.nextUrl.origin)
  const ids = (data ?? []).map(w => w.id as string)
  const [assigned, projects, { data: requests }] = await Promise.all([
    writerProjects(ids),
    companyProjectList(companyId!),
    supabase
      .from('protocol_project_requests')
      .select('id, writer_id, project_name, note, status, created_at')
      .eq('company_id', companyId!)
      .eq('status', 'pending')
      .order('created_at', { ascending: true }),
  ])
  return NextResponse.json({
    writers: (data ?? []).map(({ token, ...w }) => ({
      ...w,
      invite_url: w.status === 'invited' && token ? `${base}/protokolant/zaproszenie/${token}` : null,
      project_ids: (assigned.get(w.id as string) ?? []).map(p => p.id),
    })),
    projects,
    requests: (requests ?? []).filter(r => ids.includes(r.writer_id as string)),
  })
}

/** POST /api/invoicing/protocol-writers { company_id, name, email?, defaults? } — zaproszenie protokolanta (link do skopiowania). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'site_protocols', true)
  if (g.error) return g.error
  const name = str(body.name, 200)
  if (!name) return NextResponse.json({ error: 'Podaj imię i nazwisko protokolanta' }, { status: 400 })
  const email = str(body.email, 200)?.toLowerCase() ?? null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return apiError(400, 'invalid_email')
  const token = crypto.randomBytes(24).toString('base64url')
  const { data, error } = await createServiceRoleClient()
    .from('protocol_writers')
    .insert({
      company_id: companyId,
      name,
      email,
      defaults: cleanWriterDefaults(body.defaults),
      token,
      status: 'invited',
      created_by: g.user.id,
    })
    .select('id')
    .single()
  if (error) return dbError(error.message)
  if (Array.isArray(body.project_ids) && body.project_ids.length) {
    const r = await setWriterProjects(data.id as string, companyId!, body.project_ids, g.user.id)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  }
  await applySoleWriter(data.id as string)
  return NextResponse.json({
    id: data.id,
    invite_url: `${appBaseUrl(request.nextUrl.origin)}/protokolant/zaproszenie/${token}`,
  })
}
