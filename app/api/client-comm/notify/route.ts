import { NextRequest, NextResponse } from 'next/server'
import { CHANNELS, TEMPLATE_VARS, isContractorKey, isEvent, isRefType, type TemplateVars } from '@/lib/client-comm/core'
import { ownAttachments } from '@/lib/client-comm/attachments'
import { commGuard } from '@/lib/client-comm/guard'
import { notifyEvent, prepareEvent } from '@/lib/client-comm/notify'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'

/**
 * POST – powiadomienie klienta o zdarzeniu (np. „Gotowy do odbioru” + zdjęcie).
 * preview: true → tylko treść z szablonu firmy (do poprawienia przez pracownika). Bez preview → wysyłka
 * (kliknięcie „Wyślij” po podglądzie = zatwierdzenie). To samo zdarzenie dla tego samego zlecenia nie wyjdzie drugi raz.
 */
export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, b.preview ? 'view' : 'send')
  if (g.error) return g.error
  if (!isContractorKey(b.key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
  if (!isEvent(b.event)) return NextResponse.json({ error: CC_T.err.badEvent }, { status: 400 })
  const vars: TemplateVars = {}
  for (const k of TEMPLATE_VARS) if (typeof b.vars?.[k] === 'string') vars[k] = b.vars[k].slice(0, 300)
  const input = {
    companyId: g.companyId,
    event: b.event,
    contractorKey: b.key,
    contractorName: typeof b.name === 'string' ? b.name : null,
    vars,
    refType: isRefType(b.ref_type) ? b.ref_type : null,
    refId: typeof b.ref_id === 'string' ? b.ref_id.slice(0, 100) : null,
    refLabel: typeof b.ref_label === 'string' ? b.ref_label.slice(0, 200) : null,
  }
  if (b.preview) {
    const p = await prepareEvent(input)
    return NextResponse.json({
      text: p.text,
      missing: p.missing,
      auto: p.template.auto,
      active: p.template.active,
      channel: p.template.channel,
    })
  }
  const r = await notifyEvent({
    ...input,
    text: typeof b.text === 'string' ? b.text.slice(0, 4000) : null,
    channel: CHANNELS.includes(b.channel) ? b.channel : null,
    attachments: await ownAttachments(g.companyId, b.attachments),
    actor: g.user,
    approvedByActor: true,
  })
  return NextResponse.json(r)
}
