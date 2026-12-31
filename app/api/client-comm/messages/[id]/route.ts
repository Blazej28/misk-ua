import { NextRequest, NextResponse } from 'next/server'
import { isContractorKey } from '@/lib/client-comm/core'
import { commGuard } from '@/lib/client-comm/guard'
import { dispatchMessage } from '@/lib/client-comm/send'
import { db } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'

/**
 * PATCH – approve (wyślij oczekującą), reject, confirm_manual („Wysłałem z telefonu” – NIE oznacza „dostarczono”),
 * assign (przypnij wiadomość od nieznanego numeru do klienta). Firma z wiadomości musi się zgadzać z firmą użytkownika.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'send')
  if (g.error) return g.error
  const d = db()
  const { data: m } = await d
    .from('customer_messages')
    .select('id, company_id, status, direction, from_address')
    .eq('id', id)
    .eq('company_id', g.companyId)
    .maybeSingle()
  if (!m) return NextResponse.json({ error: CC_T.err.notFound }, { status: 404 })
  const now = new Date().toISOString()
  if (b.action === 'approve') {
    if (m.status !== 'pending_approval') return NextResponse.json({ error: CC_T.err.notPending }, { status: 409 })
    if (typeof b.text === 'string' && b.text.trim())
      await d
        .from('customer_messages')
        .update({ body: b.text.trim().slice(0, 4000) })
        .eq('id', id)
    // Zmiana statusu warunkowo – dwa kliknięcia naraz nie wyślą wiadomości dwa razy
    const { data: lock } = await d
      .from('customer_messages')
      .update({ status: 'sent', approved_by: g.user.id, approved_by_name: g.user.name })
      .eq('id', id)
      .eq('status', 'pending_approval')
      .select('id')
    if (!lock?.length) return NextResponse.json({ error: CC_T.err.notPending }, { status: 409 })
    return NextResponse.json(await dispatchMessage(id, { approvedBy: g.user }))
  }
  if (b.action === 'reject') {
    await d
      .from('customer_messages')
      .update({ status: 'rejected', approved_by: g.user.id, approved_by_name: g.user.name })
      .eq('id', id)
      .eq('status', 'pending_approval')
    return NextResponse.json({ ok: true })
  }
  if (b.action === 'confirm_manual') {
    await d
      .from('customer_messages')
      .update({ status: 'manual_confirmed', confirmed_at: now, sent_by: g.user.id, sent_by_name: g.user.name })
      .eq('id', id)
      .eq('status', 'manual_ready')
    return NextResponse.json({ ok: true })
  }
  if (b.action === 'assign') {
    if (!isContractorKey(b.key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
    await d.from('customer_messages').update({ contractor_key: b.key }).eq('id', id)
    // Kolejne wiadomości z tego numeru też trafią do tego klienta
    if (m.direction === 'in' && m.from_address) {
      await d.from('customer_contacts').upsert(
        {
          company_id: g.companyId,
          contractor_key: b.key,
          phone: m.from_address,
          updated_by: g.user.id,
          updated_at: now,
        },
        { onConflict: 'company_id,contractor_key', ignoreDuplicates: true },
      )
      await d
        .from('customer_messages')
        .update({ contractor_key: b.key })
        .eq('company_id', g.companyId)
        .eq('from_address', m.from_address)
        .is('contractor_key', null)
    }
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: CC_T.err.badAction }, { status: 400 })
}
