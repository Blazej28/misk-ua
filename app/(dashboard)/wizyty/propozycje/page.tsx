'use client'

import { useCallback, useEffect, useState } from 'react'
import { MessageSquareReply, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { fmtDateTime } from '@/lib/przechowalnia/country'
import { T, fmtSlot } from '@/lib/bookings/texts'
import { ProposeForm } from '@/components/wizyty/propose-form'
import {
  BookingsHeader,
  MessageOutcome,
  MigrationNotice,
  Page,
  useCatalog,
  type MessageResult,
  type SlotRow,
} from '@/components/wizyty/ui'

interface OfferRow {
  id: string
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  channel: 'sms' | 'whatsapp' | 'email' | null
  service_id: string | null
  slots: SlotRow[]
  status: string
  last_reply: string | null
  expires_at: string
  created_at: string
  reschedule_of: string | null
}
interface Msg {
  id: string
  offer_id: string | null
  appointment_id: string | null
  direction: 'in' | 'out'
  kind: string
  channel: string | null
  body: string
  status: string
  open_url: string | null
  created_at: string
}

function Offer({ o, messages, onChanged }: { o: OfferRow; messages: Msg[]; onChanged: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ outcome: string; reply: string; message?: MessageResult | null } | null>(null)
  const [open, setOpen] = useState(false)
  const reply = async () => {
    setBusy(true)
    try {
      setRes(
        await api(`/api/wizyty/offers/${o.id}`, { method: 'POST', body: JSON.stringify({ action: 'reply', text }) }),
      )
      setText('')
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const close = async () => {
    await api(`/api/wizyty/offers/${o.id}`, { method: 'POST', body: JSON.stringify({ action: 'cancel' }) }).catch(e =>
      toast.error((e as Error).message),
    )
    onChanged()
  }
  const isOpen = o.status === 'open' && Date.parse(o.expires_at) > Date.now()
  return (
    <Card>
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {o.customer_name ?? T.none}{' '}
            <span className="font-normal text-muted-foreground">
              · {o.customer_phone ?? o.customer_email} · {o.channel ? T.channel[o.channel] : ''}
            </span>
          </span>
          <Badge variant={isOpen ? 'default' : 'secondary'}>
            {isOpen ? T.offerStatus.open : (T.offerStatus[o.status] ?? o.status)}
          </Badge>
        </div>
        <p>{o.slots.map((s, i) => `${i + 1}) ${fmtSlot(s.start)}`).join(' · ')}</p>
        <p className="text-xs text-muted-foreground">
          {fmtDateTime(o.created_at)} · {T.offers.expires}: {fmtDateTime(o.expires_at)}
        </p>
        {o.last_reply && (
          <p className="rounded bg-muted p-2 text-xs">
            {T.offers.lastReply}: „{o.last_reply}”
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {isOpen && (
            <Button size="sm" variant="outline" onClick={() => setOpen(x => !x)}>
              <MessageSquareReply className="mr-1 h-3.5 w-3.5" /> {T.offers.pasteReply}
            </Button>
          )}
          {messages.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setOpen(x => !x)}>
              {T.offers.messages} ({messages.length})
            </Button>
          )}
          {isOpen && (
            <Button size="sm" variant="ghost" onClick={close}>
              <X className="mr-1 h-3.5 w-3.5" /> {T.offers.cancelOffer}
            </Button>
          )}
        </div>
        {open && (
          <div className="space-y-2 rounded-md bg-muted/40 p-2">
            {isOpen && (
              <>
                <p className="text-xs text-muted-foreground">{T.offers.pasteHint}</p>
                <textarea
                  className="min-h-16 w-full rounded-md border border-input bg-background p-2 text-sm"
                  value={text}
                  onChange={e => setText(e.target.value)}
                />
                <Button size="sm" onClick={reply} disabled={busy || !text.trim()}>
                  {T.offers.interpret}
                </Button>
              </>
            )}
            {messages.map(m => (
              <div
                key={m.id}
                className={`rounded p-2 text-xs ${m.direction === 'in' ? 'bg-background' : 'bg-primary/10'}`}
              >
                <span className="text-muted-foreground">
                  {fmtDateTime(m.created_at)} · {m.channel ? (T.channel[m.channel as 'sms'] ?? m.channel) : ''} ·{' '}
                  {T.msgStatus[m.status] ?? m.status}
                </span>
                <p className="whitespace-pre-wrap">{m.body}</p>
                {m.status === 'manual' && m.open_url && (
                  <a href={m.open_url} target="_blank" rel="noreferrer" className="text-primary underline">
                    <Send className="mr-1 inline h-3 w-3" />
                    {T.calendar.sendFromPhone}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
        {res && (
          <div className="space-y-1 rounded-md border p-2">
            <p className="font-medium">{T.offers.outcome[res.outcome] ?? res.outcome}</p>
            <p className="text-xs text-muted-foreground">{T.offers.reply}:</p>
            <p className="whitespace-pre-wrap text-sm">{res.reply}</p>
            <MessageOutcome message={res.message} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/** Propozycje terminów i odpowiedzi klientów (też wklejone ręcznie, gdy klient odpisał na prywatny telefon). */
export default function OffersPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data: catalog, needsMigration } = useCatalog(companyId)
  const [data, setData] = useState<{ offers: OfferRow[]; messages: Msg[] } | null>(null)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => {
    if (!companyId) return
    api<{ offers: OfferRow[]; messages: Msg[] }>(`/api/wizyty/offers?company_id=${companyId}`)
      .then(setData)
      .catch(e => toast.error((e as Error).message))
  }, [companyId])
  useEffect(load, [load])
  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <BookingsHeader
        title={T.offers.title}
        subtitle={T.offers.subtitle}
        actions={
          <Button onClick={() => setAdding(a => !a)}>
            <Send className="mr-1.5 h-4 w-4" /> {T.calendar.propose}
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      {adding && catalog && <ProposeForm companyId={companyId} catalog={catalog} onDone={load} />}
      {data && !data.offers.length && <p className="text-sm text-muted-foreground">{T.offers.empty}</p>}
      <div className="space-y-3">
        {data?.offers.map(o => (
          <Offer
            key={o.id}
            o={o}
            messages={data.messages.filter(m => m.offer_id === o.id).reverse()}
            onChanged={load}
          />
        ))}
      </div>
    </Page>
  )
}
