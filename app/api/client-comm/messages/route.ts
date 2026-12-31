import { NextRequest, NextResponse } from 'next/server'
import { CHANNELS, isContractorKey, isRefType } from '@/lib/client-comm/core'
import { ownAttachments } from '@/lib/client-comm/attachments'
import { commGuard } from '@/lib/client-comm/guard'
import { sendCustomerMessage } from '@/lib/client-comm/send'
import { db } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const COLS =
  'id, contractor_key, direction, channel, mode, provider, status, from_address, to_address, subject, body, attachments, ref_type, ref_id, ref_label, event, purpose, sent_by_name, approved_by_name, error, cost, currency, created_at, sent_at, delivered_at, read_at, confirmed_at'

/**
 * GET – historia komunikacji. ?key=… (jeden klient, chronologicznie) albo ?scope=pending|manual|unassigned|all (cała firma).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const g = await commGuard(sp.get('company_id'), 'view')
  if (g.error) return g.error
  let q = db()
    .from('customer_messages')
    .select(COLS)
    .eq('company_id', g.companyId)
    .order('created_at', { ascending: false })
    .limit(300)
  const key = sp.get('key')
  const scope = sp.get('scope')
  if (key) {
    if (!isContractorKey(key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
    q = q.eq('contractor_key', key)
  } else if (scope === 'pending') q = q.eq('status', 'pending_approval')
  else if (scope === 'manual') q = q.eq('status', 'manual_ready')
  else if (scope === 'unassigned') q = q.is('contractor_key', null).eq('direction', 'in')
  const { data, error } = await q
  if (error)
    return NextResponse.json(
      { error: safeErrorText(error?.message), messages: [] },
      { status: safeErrorStatus(error?.message) },
    )
  return NextResponse.json({ messages: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST – wiadomość do klienta z kartoteki (SMS, WhatsApp, e-mail) z załącznikami i przypięciem do zlecenia/faktury/pojazdu/projektu. */
export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'send')
  if (g.error) return g.error
  if (!isContractorKey(b.key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
  const channel = CHANNELS.includes(b.channel) ? b.channel : null
  const attachments = await ownAttachments(g.companyId, b.attachments)
  const r = await sendCustomerMessage({
    companyId: g.companyId,
    to: {
      contractorKey: b.key,
      phone: typeof b.phone === 'string' ? b.phone : null,
      email: typeof b.email === 'string' ? b.email : null,
    },
    channel,
    text: typeof b.text === 'string' ? b.text.slice(0, 4000) : '',
    subject: typeof b.subject === 'string' ? b.subject.slice(0, 200) : null,
    purpose: b.purpose === 'marketing' ? 'marketing' : 'manual',
    refType: isRefType(b.ref_type) ? b.ref_type : null,
    refId: typeof b.ref_id === 'string' ? b.ref_id.slice(0, 100) : null,
    refLabel: typeof b.ref_label === 'string' ? b.ref_label.slice(0, 200) : null,
    actor: g.user,
    attachments,
  })
  return NextResponse.json(r, { status: r.status === 'failed' && !r.messageId ? 400 : 200 })
}
