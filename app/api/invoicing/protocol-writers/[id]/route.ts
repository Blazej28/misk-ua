import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { appBaseUrl } from '@/lib/invoicing/invoice-email'
import { cleanWriterDefaults } from '@/lib/invoicing/site-protocols'
import { applySoleWriter, setWriterProjects } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, status, defaults')
    .eq('id', id)
    .maybeSingle()
  return data as { id: string; company_id: string; status: string; defaults: Record<string, unknown> | null } | null
}

/**
 * PATCH /api/invoicing/protocol-writers/[id]
 *  { action: 'new_link' } — nowy link zaproszenia (stary przestaje działać)
 *  { defaults, name } — zmiana podpowiedzi do formularza
 *  { project_ids } — projekty, do których protokolant może sporządzać protokoły
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const w = await load(id)
  if (!w || w.status === 'revoked') return NextResponse.json({ error: 'Nie znaleziono protokolanta' }, { status: 404 })
  const g = await guardCompany(w.company_id, 'invoices', undefined, 'site_protocols', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  if (body.action === 'new_link') {
    if (w.status !== 'invited')
      return NextResponse.json({ error: 'Protokolant już przyjął zaproszenie' }, { status: 409 })
    const token = crypto.randomBytes(24).toString('base64url')
    const { error } = await supabase.from('protocol_writers').update({ token }).eq('id', id)
    if (error) return dbError(error.message)
    return NextResponse.json({ invite_url: `${appBaseUrl(request.nextUrl.origin)}/protokolant/zaproszenie/${token}` })
  }
  if ('project_ids' in body) {
    const r = await setWriterProjects(id, w.company_id, body.project_ids, g.user.id)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
    if (!('defaults' in body) && !('name' in body)) return NextResponse.json({ ok: true })
  }
  const patch: Record<string, unknown> = {}
  // Protokolant z własnej firmy zostaje nim po zmianie podpowiedzi
  if ('defaults' in body)
    patch.defaults = cleanWriterDefaults({
      ...((body.defaults ?? {}) as Record<string, unknown>),
      internal: w.defaults?.internal,
    })
  if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim().slice(0, 200)
  if (!Object.keys(patch).length) return apiError(400, 'no_changes')
  const { error } = await supabase.from('protocol_writers').update(patch).eq('id', id)
  if (error) return dbError(error.message)
  await applySoleWriter(id)
  return NextResponse.json({ ok: true })
}

/** DELETE — odebranie dostępu (protokoły zostają w firmie, protokolant przestaje je widzieć). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const w = await load(id)
  if (!w) return NextResponse.json({ error: 'Nie znaleziono protokolanta' }, { status: 404 })
  const g = await guardCompany(w.company_id, 'invoices', undefined, 'site_protocols', true)
  if (g.error) return g.error
  const { error } = await createServiceRoleClient()
    .from('protocol_writers')
    .update({ status: 'revoked', token: null })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
