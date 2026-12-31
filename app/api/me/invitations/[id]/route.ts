import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { sendInvitationLink, type InvitationRow } from '@/lib/team-server'

export const dynamic = 'force-dynamic'

/**
 * POST /api/me/invitations/[id] → „Wyślij link”: wysyła na zaproszony adres link z zaproszeniem (adres musi się zgadzać).
 * Do firmy dołącza się dopiero po kliknięciu linku z e-maila (potwierdza, że adres należy do tej osoby).
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser()
  if (u.error) return u.error
  const { id } = await params
  const { data } = await createServiceRoleClient()
    .from('company_invitations')
    .select('id, company_id, kind, email, role, permissions, status, expires_at')
    .eq('id', id)
    .maybeSingle()
  if (!data) return NextResponse.json({ success: false, error: 'Zaproszenie nie istnieje' }, { status: 404 })
  const res = await sendInvitationLink(data as InvitationRow, u.user)
  if (!res.success) return NextResponse.json(res, { status: res.status })
  return NextResponse.json(res)
}
