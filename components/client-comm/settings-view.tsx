'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Check, Loader2, MessageSquareText, Phone } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import {
  CHANNELS,
  EVENTS,
  ROLE_CHOICES,
  TEMPLATE_VARS,
  type CommChannel,
  type CommEvent,
  type SenderMode,
} from '@/lib/client-comm/core'
import { CC_T, fmtMoney } from '@/lib/client-comm/texts'
import { CB_T } from '@/lib/comm-billing/texts'
import { BillingView } from './billing-view'
import { MessageList, type CommMessage } from './message-list'
import { MetaSignupButton } from './meta-signup'
import { WaOwnGuide, WaSimpleHint } from './wa-own-guide'

interface PublicChannel {
  id: string
  channel: CommChannel
  mode: SenderMode
  provider: string
  status: 'active' | 'pending' | 'off'
  sender_number: string | null
  sender_name: string | null
  provider_ref: string | null
  waba_id: string | null
  requested_at: string | null
  activated_at: string | null
  last_error: string | null
  has_secret: boolean
}
interface Tpl {
  event: CommEvent
  body: string
  channel: CommChannel | null
  auto: boolean
  active: boolean
  wa_template: string | null
}
interface Data {
  settings: {
    allowed_roles: string[]
    reply_to_email: string | null
    email_sender_name: string | null
    price_sms: number
    price_wa: number
    price_wa_template: number
    monthly_limit: number
  }
  channels: Record<CommChannel, PublicChannel | null>
  templates: Record<CommEvent, Tpl>
  usage: Record<CommChannel, { api: number; manual: number; inbound: number; cost: number }>
  canManage: boolean
  canSend: boolean
  embeddedSignup: { appId: string; configId: string } | null
}

async function call(
  url: string,
  method: string,
  body: unknown,
): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) toast.error(String(data.error ?? CC_T.error))
  return { ok: res.ok, data }
}

function View() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const sp = useSearchParams()
  const [tab, setTab] = useState(sp.get('tab') ?? 'sender')
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!cid) return
    fetch(`/api/client-comm/settings?company_id=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error ?? CC_T.error)
        setData(j)
        setErr(null)
      })
      .catch(e => setErr((e as Error).message))
  }, [cid])
  useEffect(() => {
    setData(null)
    load()
  }, [load])

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">{CC_T.chooseCompany}</p>
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <MessageSquareText className="h-6 w-6" /> {CC_T.title}
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{CC_T.intro}</p>
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {!data && !err && (
        <p className="text-sm text-muted-foreground">
          <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
          {CC_T.loading}
        </p>
      )}
      {data && (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="flex-wrap">
            <TabsTrigger value="sender">{CC_T.tabs.sender}</TabsTrigger>
            <TabsTrigger value="templates">{CC_T.tabs.templates}</TabsTrigger>
            <TabsTrigger value="pending">{CC_T.tabs.pending}</TabsTrigger>
            <TabsTrigger value="historia">{CC_T.tabs.history}</TabsTrigger>
            <TabsTrigger value="saldo">{CB_T.tab}</TabsTrigger>
          </TabsList>
          <TabsContent value="sender" className="space-y-4">
            {(['whatsapp', 'sms'] as const).map(ch => (
              <ChannelCard
                key={ch}
                cid={cid}
                channel={ch}
                row={data.channels[ch]}
                canManage={data.canManage}
                signup={data.embeddedSignup}
                onChange={load}
              />
            ))}
            <EmailCard cid={cid} data={data} onChange={load} />
            <PermissionsCard cid={cid} data={data} onChange={load} />
          </TabsContent>
          <TabsContent value="templates" className="space-y-3">
            <p className="max-w-3xl text-sm text-muted-foreground">{CC_T.templatesIntro}</p>
            <p className="max-w-3xl rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
              {CC_T.waRulesInfo}
            </p>
            {EVENTS.map(e => (
              <TemplateCard key={e} cid={cid} tpl={data.templates[e]} canManage={data.canManage} onChange={load} />
            ))}
          </TabsContent>
          <TabsContent value="pending" className="space-y-3">
            <p className="text-sm text-muted-foreground">{CC_T.pendingIntro}</p>
            <ScopeList cid={cid} scope="pending" canSend={data.canSend} />
            <ScopeList cid={cid} scope="manual" canSend={data.canSend} />
          </TabsContent>
          <TabsContent value="historia" className="space-y-4">
            <UsageCard data={data} />
            <p className="text-sm text-muted-foreground">{CC_T.historyIntro}</p>
            <h3 className="text-sm font-semibold">{CC_T.unassigned}</h3>
            <ScopeList cid={cid} scope="unassigned" canSend={data.canSend} assign />
            <h3 className="text-sm font-semibold">{CC_T.timeline.title}</h3>
            <ScopeList cid={cid} scope="all" canSend={data.canSend} showContractor />
          </TabsContent>
          <TabsContent value="saldo" className="space-y-4">
            <BillingView cid={cid} canManage={data.canManage} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

function StatusBadge({ row }: { row: PublicChannel | null }) {
  if (!row || row.status === 'off') return <Badge variant="outline">{row ? CC_T.status.off : CC_T.status.none}</Badge>
  return <Badge variant={row.status === 'active' ? 'default' : 'secondary'}>{CC_T.status[row.status]}</Badge>
}

function ChannelCard(p: {
  cid: string
  channel: 'whatsapp' | 'sms'
  row: PublicChannel | null
  canManage: boolean
  signup: Data['embeddedSignup']
  onChange: () => void
}) {
  const { cid, channel, row } = p
  const current: SenderMode = row && row.status !== 'off' ? row.mode : 'manual'
  const [mode, setMode] = useState<SenderMode>(current)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState<Record<string, string>>({})
  const [manualMeta, setManualMeta] = useState(false)
  useEffect(() => setMode(current), [current])
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF(v => ({ ...v, [k]: e.target.value }))
  const run = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true)
    const r = await call('/api/client-comm/channels', 'PUT', { company_id: cid, channel, action, ...f, ...extra })
    setBusy(false)
    if (r.ok) {
      toast.success(r.data.number ? CC_T.waOwn.connected(String(r.data.number)) : CC_T.saved)
      setF({})
      p.onChange()
    }
  }
  const field = (k: string, label: string, type = 'text') => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input aria-label={label} type={type} value={f[k] ?? ''} onChange={set(k)} autoComplete="off" />
    </div>
  )
  const disabled = !p.canManage || busy

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Phone className="h-4 w-4" /> {CC_T.channel[channel]} <StatusBadge row={row} />
          {row?.sender_number && row.status !== 'off' && (
            <span className="text-sm font-normal text-muted-foreground">{row.sender_number}</span>
          )}
          {row?.sender_name && row.status !== 'off' && (
            <span className="text-sm font-normal text-muted-foreground">· {row.sender_name}</span>
          )}
        </CardTitle>
        {row?.last_error && (
          <CardDescription className="text-amber-700">
            {CC_T.lastError}: {row.last_error}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 md:grid-cols-3">
          {(['own', 'misk', 'manual'] as SenderMode[]).map(m => (
            <button
              key={m}
              type="button"
              disabled={!p.canManage}
              onClick={() => setMode(m)}
              className={`rounded-md border p-3 text-left text-sm transition-colors ${mode === m ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}
            >
              <div className="font-medium">
                {current === m && <Check className="mr-1 inline h-4 w-4 text-primary" />}
                {CC_T.mode[m]}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">{CC_T.modeHint[m]}</div>
            </button>
          ))}
        </div>

        {mode === 'own' && channel === 'whatsapp' && (
          <div className="space-y-3 rounded-md border p-3">
            {p.signup ? (
              <MetaSignupButton
                cid={cid}
                appId={p.signup.appId}
                configId={p.signup.configId}
                disabled={disabled}
                onDone={p.onChange}
              />
            ) : (
              <p className="text-xs text-muted-foreground">{CC_T.waOwn.signupOff}</p>
            )}
            {!p.signup && row?.mode !== 'own' && (
              <WaSimpleHint disabled={!p.canManage} onChooseManual={() => setMode('manual')} />
            )}
            {!p.signup && <WaOwnGuide />}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={manualMeta} onCheckedChange={v => setManualMeta(v === true)} />{' '}
              {CC_T.waOwn.manualEntry}
            </label>
            {manualMeta && (
              <div className="grid gap-2 md:grid-cols-2">
                <div className="space-y-1">
                  {field('phone_number_id', CC_T.waOwn.phoneNumberId)}
                  <p className="text-xs text-muted-foreground">{CC_T.waOwn.phoneNumberIdHint}</p>
                </div>
                <div className="space-y-1">
                  {field('waba_id', CC_T.waOwn.wabaId)}
                  <p className="text-xs text-muted-foreground">{CC_T.waOwn.wabaIdHint}</p>
                </div>
                <div className="md:col-span-2">{field('token', CC_T.waOwn.token, 'password')}</div>
                <p className="text-xs text-muted-foreground md:col-span-2">{CC_T.waOwn.tokenHint}</p>
                {field('pin', CC_T.waOwn.pin, 'password')}
                <p className="text-xs text-muted-foreground md:col-span-2">{CC_T.waOwn.pinHint}</p>
                <div>
                  <Button size="sm" disabled={disabled} onClick={() => run('own_meta')}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {CC_T.waOwn.check}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'own' && channel === 'sms' && (
          <div className="space-y-3 rounded-md border p-3">
            <p className="text-sm">
              {CC_T.smsOwn.provider}: {CC_T.smsOwn.smsapi}
            </p>
            <div className="grid gap-2 md:grid-cols-2">
              {field('token', CC_T.smsOwn.token, 'password')}
              {field('sender_name', CC_T.smsOwn.senderName)}
              <div>
                <Button size="sm" disabled={disabled} onClick={() => run('own_smsapi')}>
                  {CC_T.save}
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{CC_T.waOwn.tokenHint}</p>
          </div>
        )}

        {mode === 'misk' && (
          <div className="space-y-2 rounded-md border p-3">
            {row?.mode === 'misk' && row.status === 'pending' ? (
              <p className="text-sm">{CC_T.misk.requested}</p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">{CC_T.misk.costInfo}</p>
                <Textarea rows={2} placeholder={CC_T.misk.note} value={f.note ?? ''} onChange={set('note')} />
                <Button
                  size="sm"
                  disabled={disabled || (row?.mode === 'misk' && row.status === 'active')}
                  onClick={() => run('request_misk')}
                >
                  {CC_T.misk.request}
                </Button>
              </>
            )}
          </div>
        )}

        {mode === 'manual' && current !== 'manual' && (
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => run('manual')}>
            {CC_T.setManual}
          </Button>
        )}
        {row && row.status !== 'off' && row.mode !== 'manual' && p.canManage && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run('off')}>
            {CC_T.turnOff}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function useSettingsForm(data: Data) {
  const s = data.settings
  return useState({
    allowed_roles: s.allowed_roles,
    reply_to_email: s.reply_to_email ?? '',
    email_sender_name: s.email_sender_name ?? '',
    price_sms: String(s.price_sms),
    price_wa: String(s.price_wa),
    price_wa_template: String(s.price_wa_template),
    monthly_limit: String(s.monthly_limit),
  })
}

function EmailCard({ cid, data, onChange }: { cid: string; data: Data; onChange: () => void }) {
  const [f, setF] = useSettingsForm(data)
  const save = async () => {
    const r = await call('/api/client-comm/settings', 'PUT', { company_id: cid, ...f })
    if (r.ok) {
      toast.success(CC_T.saved)
      onChange()
    }
  }
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{CC_T.emailCard.title}</CardTitle>
        <CardDescription>{CC_T.emailCard.desc}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 md:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">{CC_T.emailCard.replyTo}</Label>
          <Input
            aria-label={CC_T.emailCard.replyTo}
            type="email"
            value={f.reply_to_email}
            disabled={!data.canManage}
            onChange={e => setF({ ...f, reply_to_email: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{CC_T.emailCard.senderName}</Label>
          <Input
            aria-label={CC_T.emailCard.senderName}
            value={f.email_sender_name}
            disabled={!data.canManage}
            onChange={e => setF({ ...f, email_sender_name: e.target.value })}
          />
        </div>
        {data.canManage && (
          <div>
            <Button size="sm" onClick={save}>
              {CC_T.save}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function PermissionsCard({ cid, data, onChange }: { cid: string; data: Data; onChange: () => void }) {
  const [f, setF] = useSettingsForm(data)
  const toggle = (role: string, on: boolean) =>
    setF({ ...f, allowed_roles: on ? [...f.allowed_roles, role] : f.allowed_roles.filter(r => r !== role) })
  const save = async () => {
    const r = await call('/api/client-comm/settings', 'PUT', { company_id: cid, ...f })
    if (r.ok) {
      toast.success(CC_T.saved)
      onChange()
    }
  }
  const num = (k: 'price_sms' | 'price_wa' | 'price_wa_template' | 'monthly_limit', label: string) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        aria-label={label}
        inputMode="decimal"
        value={f[k]}
        disabled={!data.canManage}
        onChange={e => setF({ ...f, [k]: e.target.value })}
      />
    </div>
  )
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{CC_T.permissions.title}</CardTitle>
        <CardDescription>{CC_T.permissions.desc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-4">
          {ROLE_CHOICES.map(r => (
            <label key={r} className="flex items-center gap-2 text-sm">
              <Checkbox
                disabled={!data.canManage}
                checked={f.allowed_roles.includes(r)}
                onCheckedChange={v => toggle(r, v === true)}
              />{' '}
              {CC_T.permissions.roles[r]}
            </label>
          ))}
        </div>
        <div>
          <p className="text-sm font-medium">{CC_T.costs.title}</p>
          <p className="text-xs text-muted-foreground">{CC_T.costs.desc}</p>
          <div className="mt-2 grid gap-2 md:grid-cols-4">
            {num('price_sms', CC_T.costs.priceSms)}
            {num('price_wa', CC_T.costs.priceWa)}
            {num('price_wa_template', CC_T.costs.priceWaTemplate)}
            {num('monthly_limit', CC_T.costs.limit)}
          </div>
        </div>
        {data.canManage && (
          <Button size="sm" onClick={save}>
            {CC_T.save}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function UsageCard({ data }: { data: Data }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{CC_T.costs.month}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm md:grid-cols-3">
        {CHANNELS.map(c => {
          const u = data.usage[c]
          return (
            <div key={c} className="rounded-md border p-3">
              <div className="font-medium">{CC_T.channel[c]}</div>
              <div className="text-xs text-muted-foreground">
                {u.api} {CC_T.costs.api} · {u.manual} {CC_T.costs.manual} · {u.inbound} {CC_T.costs.inbound}
              </div>
              <div className="mt-1">
                {CC_T.costs.cost}: <b>{fmtMoney(u.cost)}</b>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function TemplateCard({
  cid,
  tpl,
  canManage,
  onChange,
}: {
  cid: string
  tpl: Tpl
  canManage: boolean
  onChange: () => void
}) {
  const [t, setT] = useState(tpl)
  const [dirty, setDirty] = useState(false)
  useEffect(() => {
    setT(tpl)
    setDirty(false)
  }, [tpl])
  const upd = (patch: Partial<Tpl>) => {
    setT({ ...t, ...patch })
    setDirty(true)
  }
  const save = async (extra: Record<string, unknown> = {}) => {
    const r = await call('/api/client-comm/templates', 'PUT', { company_id: cid, ...t, ...extra })
    if (r.ok) {
      toast.success(CC_T.saved)
      onChange()
    }
  }
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-3 text-sm">
          {CC_T.events[t.event]}
          {CC_T.eventAutoHint[t.event] && (
            <span className="text-xs font-normal text-muted-foreground">({CC_T.eventAutoHint[t.event]})</span>
          )}
          <label className="ml-auto flex items-center gap-2 text-xs font-normal">
            <Switch disabled={!canManage} checked={t.active} onCheckedChange={v => upd({ active: v })} />{' '}
            {CC_T.tplActive}
          </label>
          <label className="flex items-center gap-2 text-xs font-normal">
            <Switch disabled={!canManage} checked={t.auto} onCheckedChange={v => upd({ auto: v })} /> {CC_T.tplAuto}
          </label>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <Textarea rows={3} disabled={!canManage} value={t.body} onChange={e => upd({ body: e.target.value })} />
        {canManage && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <span className="text-muted-foreground">{CC_T.insertVar}</span>
            {TEMPLATE_VARS.map(v => (
              <button
                key={v}
                type="button"
                className="rounded border px-1.5 py-0.5 hover:bg-muted"
                onClick={() => upd({ body: `${t.body} {{${v}}}`.trim() })}
              >
                {CC_T.vars[v]}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-2 md:grid-cols-3">
          <div className="space-y-1">
            <Label className="text-xs">{CC_T.tplChannel}</Label>
            <select
              aria-label={CC_T.tplChannel}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              disabled={!canManage}
              value={t.channel ?? ''}
              onChange={e => upd({ channel: (e.target.value || null) as CommChannel | null })}
            >
              <option value="">{CC_T.tplChannelAuto}</option>
              {CHANNELS.map(c => (
                <option key={c} value={c}>
                  {CC_T.channel[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label className="text-xs">{CC_T.tplWa}</Label>
            <Input
              aria-label={CC_T.tplWa}
              disabled={!canManage}
              value={t.wa_template ?? ''}
              placeholder="misk_klient_powiadomienie"
              onChange={e => upd({ wa_template: e.target.value || null })}
            />
          </div>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button size="sm" disabled={!dirty} onClick={() => save()}>
              {CC_T.save}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => save({ reset: true })}>
              {CC_T.tplReset}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

interface ContractorOpt {
  key: string
  name: string
}

function ScopeList({
  cid,
  scope,
  canSend,
  assign,
  showContractor,
}: {
  cid: string
  scope: 'pending' | 'manual' | 'unassigned' | 'all'
  canSend: boolean
  assign?: boolean
  showContractor?: boolean
}) {
  const [rows, setRows] = useState<CommMessage[] | null>(null)
  const [contractors, setContractors] = useState<ContractorOpt[]>([])
  const load = useCallback(() => {
    fetch(`/api/client-comm/messages?company_id=${encodeURIComponent(cid)}&scope=${scope}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { messages: [] }))
      .then(j => setRows(j.messages ?? []))
      .catch(() => setRows([]))
  }, [cid, scope])
  useEffect(load, [load])
  useEffect(() => {
    if (!assign && !showContractor) return
    fetch(`/api/invoicing/contractors?company_id=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { contractors: [] }))
      .then(j => setContractors((j.contractors ?? []).map((c: ContractorOpt) => ({ key: c.key, name: c.name }))))
      .catch(() => undefined)
  }, [cid, assign, showContractor])
  const names = useMemo(() => new Map(contractors.map(c => [c.key, c.name])), [contractors])
  if (rows === null) return <Loader2 className="h-4 w-4 animate-spin" />
  if (!rows.length) return <p className="text-sm text-muted-foreground">{CC_T.pendingEmpty}</p>
  return (
    <MessageList
      cid={cid}
      messages={rows}
      canSend={canSend}
      onChanged={load}
      newestFirst
      extra={m => (
        <span className="flex flex-wrap items-center gap-2">
          {showContractor && m.contractor_key && (
            <Link
              className="text-xs underline"
              href={`/invoices/contractors/${encodeURIComponent(m.contractor_key)}?tab=komunikacja`}
            >
              {names.get(m.contractor_key) ?? CC_T.openCard}
            </Link>
          )}
          {assign && canSend && (
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              defaultValue=""
              onChange={async e => {
                if (!e.target.value) return
                const r = await call(`/api/client-comm/messages/${m.id}`, 'PATCH', {
                  company_id: cid,
                  action: 'assign',
                  key: e.target.value,
                })
                if (r.ok) load()
              }}
            >
              <option value="">{CC_T.assignPick}</option>
              {contractors.slice(0, 500).map(c => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </span>
      )}
    />
  )
}

export function ClientCommSettings() {
  return (
    <Suspense fallback={null}>
      <View />
    </Suspense>
  )
}
