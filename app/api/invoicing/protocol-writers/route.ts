import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { appBaseUrl } from '@/lib/invoicing/invoice-email'
import { cleanWriterDefaults } from '@/lib/invoicing/site-protocols'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** GET /api/invoicing/protocol-writers?company_id=… — protokolanci firmy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, name, email, defaults, status, token, created_at, accepted_at, users(email, name)')
    .eq('company_id', companyId!)
    .neq('status', 'revoked')
    .order('created_at', { ascending: false })
  if (error) return dbError(error.message)
  const base = appBaseUrl(request.nextUrl.origin)
  return NextResponse.json({
    writers: (data ?? []).map(({ token, ...w }) => ({ ...w, invite_url: w.status === 'invited' && token ? `${base}/protokolant/zaproszenie/${token}` : null })),
  })
}

/** POST /api/invoicing/protocol-writers { company_id, name, email?, defaults? } — zaproszenie protokolanta (link do skopiowania). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const name = str(body.name, 200)
  if (!name) return NextResponse.json({ error: 'Podaj imię i nazwisko protokolanta' }, { status: 400 })
  const email = str(body.email, 200)?.toLowerCase() ?? null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'Nieprawidłowy adres e-mail' }, { status: 400 })
  const token = crypto.randomBytes(24).toString('base64url')
  const { data, error } = await createServiceRoleClient()
    .from('protocol_writers')
    .insert({ company_id: companyId, name, email, defaults: cleanWriterDefaults(body.defaults), token, status: 'invited', created_by: g.user.id })
    .select('id')
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ id: data.id, invite_url: `${appBaseUrl(request.nextUrl.origin)}/protokolant/zaproszenie/${token}` })
}
