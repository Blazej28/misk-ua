'use client'

import { useState } from 'react'
import { CheckCheck, ExternalLink, Paperclip, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { manualLink, type CommChannel, type MsgStatus, type RefType } from '@/lib/client-comm/core'
import { CC_T, fmtDateTime } from '@/lib/client-comm/texts'

export interface CommMessage {
  id: string
  contractor_key: string | null
  direction: 'in' | 'out'
  channel: CommChannel
  mode: 'api' | 'manual'
  status: MsgStatus
  from_address: string | null
  to_address: string | null
  subject: string | null
  body: string
  attachments: { token: string; name: string; mime: string }[] | null
  ref_type: RefType | null
  ref_label: string | null
  event: string | null
  sent_by_name: string | null
  approved_by_name: string | null
  error: string | null
  created_at: string
}

const statusVariant = (s: MsgStatus): 'default' | 'secondary' | 'destructive' | 'outline' =>
  s === 'failed'
    ? 'destructive'
    : s === 'read' || s === 'delivered'
      ? 'default'
      : s === 'pending_approval' || s === 'manual_ready'
        ? 'secondary'
        : 'outline'

/** Lista wiadomości (historia klienta albo listy firmy) z akcjami: zatwierdź/odrzuć, otwórz w telefonie, „Wysłałem”. */
export function MessageList({
  cid,
  messages,
  canSend,
  onChanged,
  newestFirst,
  extra,
}: {
  cid: string
  messages: CommMessage[]
  canSend: boolean
  onChanged: () => void
  newestFirst?: boolean
  extra?: (m: CommMessage) => React.ReactNode
}) {
  const list = newestFirst ? messages : [...messages].reverse()
  return (
    <ul className="space-y-2">
      {list.map(m => (
        <Item key={m.id} cid={cid} m={m} canSend={canSend} onChanged={onChanged} extra={extra?.(m)} />
      ))}
    </ul>
  )
}

function Item({
  cid,
  m,
  canSend,
  onChanged,
  extra,
}: {
  cid: string
  m: CommMessage
  canSend: boolean
  onChanged: () => void
  extra?: React.ReactNode
}) {
  const [text, setText] = useState(m.body)
  const [busy, setBusy] = useState(false)
  const act = async (action: string, body: Record<string, unknown> = {}) => {
    setBusy(true)
    const res = await fetch(`/api/client-comm/messages/${m.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: cid, action, ...body }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok || j.status === 'failed') return toast.error(j.error ?? CC_T.error)
    if (j.status === 'manual' && j.manualLink) window.open(j.manualLink, '_blank', 'noopener')
    else if (j.status === 'sent') toast.success(CC_T.compose.sent)
    onChanged()
  }
  const inbound = m.direction === 'in'
  const link =
    m.status === 'manual_ready' && m.to_address
      ? manualLink(m.channel, m.to_address, withLinks(m), m.subject ?? undefined)
      : null
  return (
    <li className={`rounded-md border p-3 text-sm ${inbound ? 'bg-muted/40' : ''} ${inbound ? 'mr-8' : 'ml-8'}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <b className="text-foreground">{inbound ? CC_T.timeline.in : CC_T.timeline.out}</b>
        <span>{CC_T.channel[m.channel]}</span>
        <span>{fmtDateTime(m.created_at)}</span>
        <Badge variant={statusVariant(m.status)} className="font-normal">
          {CC_T.msgStatus[m.status] ?? m.status}
        </Badge>
        {m.event && (
          <Badge variant="outline" className="font-normal">
            {CC_T.events[m.event as keyof typeof CC_T.events] ?? CC_T.timeline.event}
          </Badge>
        )}
        {m.ref_type && (
          <Badge variant="outline" className="font-normal">
            {CC_T.refTypes[m.ref_type]}
            {m.ref_label ? `: ${m.ref_label}` : ''}
          </Badge>
        )}
        {inbound ? m.from_address && <span>{m.from_address}</span> : m.to_address && <span>→ {m.to_address}</span>}
        {extra}
      </div>
      {m.status === 'pending_approval' && canSend ? (
        <Textarea rows={3} value={text} onChange={e => setText(e.target.value)} />
      ) : (
        <p className="whitespace-pre-wrap">{m.body}</p>
      )}
      {!!m.attachments?.length && (
        <div className="mt-1 flex flex-wrap gap-2">
          {m.attachments.map(a => (
            <a
              key={a.token}
              href={`/k/${a.token}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs underline"
            >
              <Paperclip className="h-3 w-3" /> {a.name}
            </a>
          ))}
        </div>
      )}
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {!inbound && m.sent_by_name && <span>{CC_T.timeline.by(m.sent_by_name)}</span>}
        {m.approved_by_name && <span>{CC_T.timeline.approvedBy(m.approved_by_name)}</span>}
        {m.error && m.status === 'failed' && <span className="text-destructive">{m.error}</span>}
      </div>
      {canSend && m.status === 'pending_approval' && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => act('approve', { text })}>
            <Send className="mr-1 h-4 w-4" /> {CC_T.approve}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('reject')}>
            <X className="mr-1 h-4 w-4" /> {CC_T.reject}
          </Button>
        </div>
      )}
      {canSend && m.status === 'manual_ready' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {link && (
            <Button size="sm" variant="outline" asChild>
              <a href={link} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1 h-4 w-4" /> {CC_T.compose.manualOpen[m.channel]}
              </a>
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('confirm_manual')}>
            <CheckCheck className="mr-1 h-4 w-4" /> {CC_T.compose.manualConfirm}
          </Button>
        </div>
      )}
    </li>
  )
}

function withLinks(m: CommMessage): string {
  const base = typeof window !== 'undefined' ? window.location.origin : ''
  return [m.body, ...(m.attachments ?? []).map(a => `${a.name}: ${base}/k/${a.token}`)].join('\n')
}
