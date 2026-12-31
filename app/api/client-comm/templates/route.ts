import { NextRequest, NextResponse } from 'next/server'
import { CHANNELS, isEvent } from '@/lib/client-comm/core'
import { commGuard } from '@/lib/client-comm/guard'
import { db } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** PUT – szablon powiadomienia o zdarzeniu (treść, automatycznie / do zatwierdzenia, kanał, szablon Meta). reset: true = treść domyślna. */
export async function PUT(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'manage')
  if (g.error) return g.error
  if (!isEvent(b.event)) return NextResponse.json({ error: CC_T.err.badEvent }, { status: 400 })
  const d = db()
  if (b.reset) {
    await d.from('customer_msg_templates').delete().eq('company_id', g.companyId).eq('event', b.event)
    return NextResponse.json({ ok: true })
  }
  const body = typeof b.body === 'string' ? b.body.trim().slice(0, 1500) : ''
  if (!body) return NextResponse.json({ error: CC_T.err.emptyText }, { status: 400 })
  const wa =
    typeof b.wa_template === 'string' && /^[a-z0-9_]{1,512}$/.test(b.wa_template.trim()) ? b.wa_template.trim() : null
  const { error } = await d.from('customer_msg_templates').upsert(
    {
      company_id: g.companyId,
      event: b.event,
      body,
      channel: CHANNELS.includes(b.channel) ? b.channel : null,
      auto: b.auto === true,
      active: b.active !== false,
      wa_template: wa,
      updated_by: g.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'company_id,event' },
  )
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
