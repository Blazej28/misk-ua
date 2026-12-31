'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, ExternalLink, Loader2, Paperclip, Send, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  CHANNELS,
  EVENTS,
  REF_TYPES,
  TEMPLATE_VARS,
  type CommChannel,
  type CommEvent,
  type RefType,
  type TemplateVar,
} from '@/lib/client-comm/core'
import { CC_T, fmtDateTime } from '@/lib/client-comm/texts'
import { CB_T } from '@/lib/comm-billing/texts'
import { MessageList, type CommMessage } from './message-list'

interface Contact {
  name: string | null
  phone: string | null
  email: string | null
  preferred_channel: CommChannel | null
  consent_service: boolean | null
  consent_service_at: string | null
  consent_service_source: string | null
  consent_marketing: boolean | null
  consent_marketing_at: string | null
  consent_marketing_source: string | null
  notes: string | null
}
interface Refs {
  invoices: { id: string; number: string | null; issue_date: string; gross_total: number; currency: string | null }[]
  projects: { id: string; name: string }[]
}
interface Att {
  token: string
  name: string
  mime: string
}

const sel = 'h-9 w-full rounded-md border bg-background px-2 text-sm'

/** Zakładka „Komunikacja” w kartotece kontrahenta (28B): kontakt i zgody, nowa wiadomość / powiadomienie, historia. */
export function ContractorComm({
  cid,
  contractorKey,
  contractorName,
  defaultEmail,
}: {
  cid: string
  contractorKey: string
  contractorName: string
  defaultEmail?: string | null
}) {
  const [messages, setMessages] = useState<CommMessage[] | null>(null)
  const [denied, setDenied] = useState<string | null>(null)
  const [contact, setContact] = useState<Contact | null>(null)
  const q = `company_id=${encodeURIComponent(cid)}&key=${encodeURIComponent(contractorKey)}`

  const loadMessages = useCallback(() => {
    fetch(`/api/client-comm/messages?${q}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (r.status === 403) return setDenied(j.error ?? CC_T.card.noRole)
        setMessages(j.messages ?? [])
      })
      .catch(() => setMessages([]))
  }, [q])
  const loadContact = useCallback(() => {
    fetch(`/api/client-comm/contacts?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { contact: null }))
      .then(j => setContact(j.contact ?? null))
      .catch(() => undefined)
  }, [q])
  useEffect(() => {
    loadMessages()
    loadContact()
  }, [loadMessages, loadContact])

  if (denied) return <p className="text-sm text-muted-foreground">{CC_T.card.noRole}</p>
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="space-y-4">
        <ContactCard
          cid={cid}
          contractorKey={contractorKey}
          contractorName={contractorName}
          defaultEmail={defaultEmail}
          contact={contact}
          onSaved={c => setContact(c)}
        />
        <Composer
          cid={cid}
          contractorKey={contractorKey}
          contractorName={contractorName}
          contact={contact}
          onSent={loadMessages}
        />
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{CC_T.timeline.title}</CardTitle>
        </CardHeader>
        <CardContent>
          {messages === null ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">{CC_T.timeline.empty}</p>
          ) : (
            <MessageList cid={cid} messages={messages} canSend onChanged={loadMessages} />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function consentLabel(v: boolean | null) {
  return v === true ? CC_T.card.consentYes : v === false ? CC_T.card.consentNo : CC_T.card.consentUnknown
}

function ContactCard(p: {
  cid: string
  contractorKey: string
  contractorName: string
  defaultEmail?: string | null
  contact: Contact | null
  onSaved: (c: Contact) => void
}) {
  const [f, setF] = useState({
    name: '',
    phone: '',
    email: '',
    preferred_channel: '',
    consent_service: '',
    consent_marketing: '',
    notes: '',
  })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const c = p.contact
    const tri = (v: boolean | null | undefined) => (v === true ? 'yes' : v === false ? 'no' : '')
    setF({
      name: c?.name ?? '',
      phone: c?.phone ?? '',
      email: c?.email ?? p.defaultEmail ?? '',
      preferred_channel: c?.preferred_channel ?? '',
      consent_service: tri(c?.consent_service),
      consent_marketing: tri(c?.consent_marketing),
      notes: c?.notes ?? '',
    })
  }, [p.contact, p.defaultEmail])
  const fromTri = (v: string) => (v === 'yes' ? true : v === 'no' ? false : null)
  const save = async () => {
    setBusy(true)
    const res = await fetch('/api/client-comm/contacts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_id: p.cid,
        key: p.contractorKey,
        ...f,
        consent_service: fromTri(f.consent_service),
        consent_marketing: fromTri(f.consent_marketing),
      }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(j.error ?? CC_T.error)
    toast.success(CC_T.saved)
    p.onSaved(j.contact)
  }
  const tri = (
    k: 'consent_service' | 'consent_marketing',
    label: string,
    at: string | null | undefined,
    src: string | null | undefined,
  ) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <select aria-label={label} className={sel} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}>
        <option value="">{CC_T.card.consentUnknown}</option>
        <option value="yes">{CC_T.card.consentYes}</option>
        <option value="no">{CC_T.card.consentNo}</option>
      </select>
      {at && <p className="text-[11px] text-muted-foreground">{CC_T.card.consentWhen(fmtDateTime(at), src ?? null)}</p>}
    </div>
  )
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{CC_T.card.contact}</CardTitle>
        {p.contact && (
          <CardDescription className="text-xs">
            {CC_T.card.consentService}: {consentLabel(p.contact.consent_service)} · {CC_T.card.consentMarketing}:{' '}
            {consentLabel(p.contact.consent_marketing)}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">{CC_T.card.name}</Label>
          <Input
            aria-label={CC_T.card.name}
            value={f.name}
            placeholder={p.contractorName}
            onChange={e => setF({ ...f, name: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{CC_T.card.phone}</Label>
          <Input
            aria-label={CC_T.card.phone}
            type="tel"
            value={f.phone}
            onChange={e => setF({ ...f, phone: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{CC_T.card.email}</Label>
          <Input
            aria-label={CC_T.card.email}
            type="email"
            value={f.email}
            onChange={e => setF({ ...f, email: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{CC_T.card.preferred}</Label>
          <select
            aria-label={CC_T.card.preferred}
            className={sel}
            value={f.preferred_channel}
            onChange={e => setF({ ...f, preferred_channel: e.target.value })}
          >
            <option value="">{CC_T.card.preferredNone}</option>
            {CHANNELS.map(c => (
              <option key={c} value={c}>
                {CC_T.channel[c]}
              </option>
            ))}
          </select>
        </div>
        {tri(
          'consent_service',
          CC_T.card.consentService,
          p.contact?.consent_service_at,
          p.contact?.consent_service_source,
        )}
        {tri(
          'consent_marketing',
          CC_T.card.consentMarketing,
          p.contact?.consent_marketing_at,
          p.contact?.consent_marketing_source,
        )}
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs">{CC_T.card.notes}</Label>
          <Input aria-label={CC_T.card.notes} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
        </div>
        <div>
          <Button size="sm" disabled={busy} onClick={save}>
            {CC_T.card.saveContact}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Composer(p: {
  cid: string
  contractorKey: string
  contractorName: string
  contact: Contact | null
  onSent: () => void
}) {
  const [channel, setChannel] = useState<CommChannel>('whatsapp')
  const [text, setText] = useState('')
  const [subject, setSubject] = useState('')
  const [atts, setAtts] = useState<Att[]>([])
  const [uploading, setUploading] = useState(false)
  const [refType, setRefType] = useState<RefType | ''>('')
  const [refId, setRefId] = useState('')
  const [refLabel, setRefLabel] = useState('')
  const [refs, setRefs] = useState<Refs | null>(null)
  const [event, setEvent] = useState<CommEvent | ''>('')
  const [vars, setVars] = useState<Partial<Record<TemplateVar, string>>>({})
  const [missing, setMissing] = useState<string[]>([])
  const [aiOpen, setAiOpen] = useState(false)
  const [aiText, setAiText] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [manual, setManual] = useState<{
    link: string | null
    reason?: string
    id?: string
    channel: CommChannel
  } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (p.contact?.preferred_channel) setChannel(p.contact.preferred_channel)
  }, [p.contact?.preferred_channel])
  useEffect(() => {
    fetch(`/api/client-comm/refs?company_id=${encodeURIComponent(p.cid)}&key=${encodeURIComponent(p.contractorKey)}`, {
      cache: 'no-store',
    })
      .then(r => (r.ok ? r.json() : null))
      .then(j => setRefs(j))
      .catch(() => undefined)
  }, [p.cid, p.contractorKey])

  const refPayload = () => {
    if (!refType) return {}
    if (refType === 'invoice') {
      const inv = refs?.invoices.find(i => i.id === refId)
      return { ref_type: 'invoice', ref_id: refId || null, ref_label: inv?.number ?? refLabel }
    }
    if (refType === 'project') {
      const pr = refs?.projects.find(i => i.id === refId)
      return { ref_type: 'project', ref_id: refId || null, ref_label: pr?.name ?? refLabel }
    }
    return { ref_type: refType, ref_label: refLabel }
  }

  // Podgląd powiadomienia z szablonu firmy
  useEffect(() => {
    if (!event) return
    const t = setTimeout(async () => {
      const res = await fetch('/api/client-comm/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: p.cid,
          key: p.contractorKey,
          name: p.contractorName,
          event,
          vars,
          preview: true,
          ...refPayload(),
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (res.ok) {
        setText(j.text ?? '')
        setMissing(j.missing ?? [])
        if (j.channel) setChannel(j.channel)
      }
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, vars, refType, refId, refLabel])

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    for (const file of Array.from(files).slice(0, 5)) {
      const fd = new FormData()
      fd.set('company_id', p.cid)
      fd.set('file', file)
      const res = await fetch('/api/client-comm/files', { method: 'POST', body: fd })
      const j = await res.json().catch(() => ({}))
      if (res.ok) setAtts(a => [...a, { token: j.token, name: j.name, mime: j.mime }])
      else toast.error(j.error ?? CC_T.error)
    }
    setUploading(false)
  }

  const ai = async () => {
    setAiBusy(true)
    const res = await fetch('/api/client-comm/ai-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_id: p.cid,
        key: p.contractorKey,
        name: p.contractorName,
        instruction: aiText,
        channel,
        draft: text,
      }),
    })
    const j = await res.json().catch(() => ({}))
    setAiBusy(false)
    if (!res.ok) return toast.error(j.error ?? CC_T.error)
    setText(j.text ?? '')
    setAiOpen(false)
  }

  const send = async () => {
    setBusy(true)
    const common = { company_id: p.cid, key: p.contractorKey, channel, text, attachments: atts, ...refPayload() }
    const res = event
      ? await fetch('/api/client-comm/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...common, name: p.contractorName, event, vars }),
        })
      : await fetch('/api/client-comm/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...common, subject }),
        })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (j.status === 'duplicate') return toast.warning(CC_T.compose.duplicate)
    if (!res.ok || j.status === 'failed') {
      toast.error(j.error ?? CC_T.error)
      p.onSent()
      return
    }
    if (j.status === 'manual') {
      setManual({ link: j.manualLink ?? null, reason: j.reason, id: j.messageId, channel: j.channel })
      if (j.manualLink) window.open(j.manualLink, '_blank', 'noopener')
    } else toast.success(j.status === 'pending_approval' ? CC_T.compose.pending : CC_T.compose.sent)
    setText('')
    setAtts([])
    setEvent('')
    setVars({})
    p.onSent()
  }

  const confirmManual = async () => {
    if (!manual?.id) return setManual(null)
    await fetch(`/api/client-comm/messages/${manual.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: p.cid, action: 'confirm_manual' }),
    })
    setManual(null)
    p.onSent()
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{CC_T.compose.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {manual && (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
            <p className="font-medium">{CC_T.compose.manualTitle}</p>
            {manual.reason && (
              <p className="text-xs">
                {manual.reason.startsWith('billing_')
                  ? `${CB_T.manualBilling}: ${CB_T.reason[manual.reason.slice(8)] ?? ''}`
                  : (CC_T.compose.manualWhy[manual.reason] ?? '')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {manual.link && (
                <Button size="sm" variant="outline" asChild>
                  <a href={manual.link} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="mr-1 h-4 w-4" /> {CC_T.compose.manualOpen[manual.channel]}
                  </a>
                </Button>
              )}
              <Button size="sm" onClick={confirmManual}>
                {CC_T.compose.manualConfirm}
              </Button>
              <Button aria-label="Zamknij" size="sm" variant="ghost" onClick={() => setManual(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">{CC_T.compose.channel}</Label>
            <select
              aria-label={CC_T.compose.channel}
              className={sel}
              value={channel}
              onChange={e => setChannel(e.target.value as CommChannel)}
            >
              {CHANNELS.map(c => (
                <option key={c} value={c}>
                  {CC_T.channel[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{CC_T.compose.event}</Label>
            <select
              aria-label={CC_T.compose.event}
              className={sel}
              value={event}
              onChange={e => setEvent(e.target.value as CommEvent | '')}
            >
              <option value="">{CC_T.compose.eventPick}</option>
              {EVENTS.map(ev => (
                <option key={ev} value={ev}>
                  {CC_T.events[ev]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">{CC_T.compose.ref}</Label>
            <select
              aria-label={CC_T.compose.ref}
              className={sel}
              value={refType}
              onChange={e => {
                setRefType(e.target.value as RefType | '')
                setRefId('')
              }}
            >
              <option value="">{CC_T.compose.refNone}</option>
              {REF_TYPES.map(r => (
                <option key={r} value={r}>
                  {CC_T.refTypes[r]}
                </option>
              ))}
            </select>
          </div>
          {refType === 'invoice' && refs?.invoices.length ? (
            <div className="space-y-1">
              <Label className="text-xs">{CC_T.refTypes.invoice}</Label>
              <select
                aria-label={CC_T.refTypes.invoice}
                className={sel}
                value={refId}
                onChange={e => setRefId(e.target.value)}
              >
                <option value="">—</option>
                {refs.invoices.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.number ?? i.issue_date}
                  </option>
                ))}
              </select>
            </div>
          ) : refType === 'project' && refs?.projects.length ? (
            <div className="space-y-1">
              <Label className="text-xs">{CC_T.refTypes.project}</Label>
              <select
                aria-label={CC_T.refTypes.project}
                className={sel}
                value={refId}
                onChange={e => setRefId(e.target.value)}
              >
                <option value="">—</option>
                {refs.projects.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
          ) : refType ? (
            <div className="space-y-1">
              <Label className="text-xs">{CC_T.compose.refLabel}</Label>
              <Input aria-label={CC_T.compose.refLabel} value={refLabel} onChange={e => setRefLabel(e.target.value)} />
            </div>
          ) : null}
        </div>

        {event && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-xs font-medium">{CC_T.compose.eventFill}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {TEMPLATE_VARS.filter(v => v !== 'company' && v !== 'name').map(v => (
                <Input
                  key={v}
                  placeholder={CC_T.vars[v]}
                  value={vars[v] ?? ''}
                  onChange={e => setVars({ ...vars, [v]: e.target.value })}
                />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{CC_T.compose.eventPreview}</p>
            {missing.length > 0 && (
              <p className="text-xs text-amber-700">
                {CC_T.compose.eventMissing(missing.map(m => CC_T.vars[m as TemplateVar] ?? m).join(', '))}
              </p>
            )}
          </div>
        )}

        {channel === 'email' && (
          <Input placeholder={CC_T.compose.subject} value={subject} onChange={e => setSubject(e.target.value)} />
        )}
        <Textarea
          rows={5}
          placeholder={CC_T.compose.placeholder}
          value={text}
          onChange={e => setText(e.target.value)}
        />

        {aiOpen ? (
          <div className="flex gap-2">
            <Input
              autoFocus
              placeholder={CC_T.compose.aiPlaceholder}
              value={aiText}
              onChange={e => setAiText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && ai()}
            />
            <Button size="sm" disabled={aiBusy || !aiText.trim()} onClick={ai}>
              {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            </Button>
          </div>
        ) : null}

        {atts.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {atts.map(a => (
              <span key={a.token} className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs">
                <Paperclip className="h-3 w-3" /> {a.name}
                <button type="button" onClick={() => setAtts(atts.filter(x => x.token !== a.token))}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <input ref={fileRef} type="file" multiple hidden onChange={e => upload(e.target.files)} />
        <input
          ref={camRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={e => upload(e.target.files)}
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy || !text.trim()} onClick={send}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
            {busy ? CC_T.compose.sending : CC_T.compose.send}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAiOpen(!aiOpen)}>
            <Sparkles className="mr-1 h-4 w-4" /> {CC_T.compose.ai}
          </Button>
          <Button size="sm" variant="outline" disabled={uploading} onClick={() => camRef.current?.click()}>
            <Camera className="mr-1 h-4 w-4" /> {CC_T.compose.camera}
          </Button>
          <Button size="sm" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" />}{' '}
            {CC_T.compose.attach}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{CC_T.compose.attachHint}</p>
      </CardContent>
    </Card>
  )
}
