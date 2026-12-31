import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { sellerSnapshot } from '@/lib/invoicing/invoice-service'
import { migration160Error } from '@/lib/db-missing-160'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  return createServiceRoleClient().from('accounting_notes').select('*').eq('id', id).maybeSingle()
}

/** GET – nota z danymi wystawcy (do wydruku). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: note, error } = await load(id)
  if (error) return migration160Error(error)!
  if (!note) return NextResponse.json({ error: 'Nie znaleziono noty' }, { status: 404 })
  const g = await guardCompany(note.company_id, undefined, 'invoices')
  if (g.error) return g.error
  return NextResponse.json(
    { note, issuer: await sellerSnapshot(note.company_id) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** PATCH { action: 'paid' | 'unpaid' | 'cancel', paid_at? } */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: note, error } = await load(id)
  if (error) return migration160Error(error)!
  if (!note) return NextResponse.json({ error: 'Nie znaleziono noty' }, { status: 404 })
  const g = await guardCompany(note.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { action?: string; paid_at?: string }
  const today = todayInCountry()
  const patch =
    body.action === 'paid'
      ? { status: 'paid', paid_at: /^\d{4}-\d{2}-\d{2}$/.test(body.paid_at ?? '') ? body.paid_at : today }
      : body.action === 'unpaid'
        ? { status: 'issued', paid_at: null }
        : body.action === 'cancel'
          ? { status: 'cancelled' }
          : null
  if (!patch) return apiError(400, 'unknown_operation')
  const { error: e2 } = await createServiceRoleClient()
    .from('accounting_notes')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (e2) return migration160Error(e2)!
  return NextResponse.json({ ok: true })
}
