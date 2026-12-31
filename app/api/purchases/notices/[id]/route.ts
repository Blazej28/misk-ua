import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { cancelNotice, confirmNotice, releaseNotice } from '@/lib/purchases/notices'

import { NOTICE_TEXTS } from '@/lib/purchases/notice-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/purchases/notices/[id]  { action: 'confirm' | 'reject' | 'undo' | 'cancel' }
 * confirm = „Tak, to ta”, reject = „To nie ta”, undo = „Cofnij” opis z zapowiedzi, cancel = „Anuluj zapowiedź”. Uprawnienie „Faktury”.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: n } = await createServiceRoleClient()
    .from('purchase_notices')
    .select('id, company_id')
    .eq('id', id)
    .maybeSingle()
  if (!n) return NextResponse.json({ error: NOTICE_TEXTS.errors.notFound }, { status: 404 })
  const g = await requireCompanyAccess(n.company_id, { permission: 'invoices', write: true })
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { action?: string }
  const r =
    body.action === 'confirm'
      ? await confirmNotice(id, g.access.user.id)
      : body.action === 'reject' || body.action === 'undo'
        ? await releaseNotice(id)
        : body.action === 'cancel'
          ? await cancelNotice(id)
          : { error: NOTICE_TEXTS.errors.unknown }
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  after(() => checkCompanyIfClosed(n.company_id))
  return NextResponse.json({ ok: true })
}
