'use client'

import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Camera, Printer, QrCode, Send, Trash2 } from 'lucide-react'
import { RecordLoading } from '@/components/ui/record-loading'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { uploadSetPhotos } from '@/components/przechowalnia/shrink'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate, fmtDateTime, money } from '@/lib/przechowalnia/country'
import { CONDITIONS, dotAgeYears, minTread, type Channel, type Condition } from '@/lib/przechowalnia/core'
import {
  Field,
  Page,
  SeasonBadge,
  StatusBadge,
  TiresHeader,
  selectCls,
  type SetListRow,
} from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'
import {
  LocationSelect,
  SetFields,
  formToBody,
  setToForm,
  type SetFormValue,
} from '@/components/przechowalnia/set-fields'

interface Card_ {
  set: SetListRow & {
    damages: string | null
    rims_info: string | null
    tpms_info: string | null
    price_season: number | null
    notes: string | null
    customer_id: string
  }
  customer: { id: string; name: string; phone: string | null; email: string | null; preferred_channel: Channel } | null
  vehicle: { id: string; plate: string; make: string | null; model: string | null } | null
  location: { id: string; code: string } | null
  stays: {
    id: string
    season_label: string | null
    received_at: string
    received_by_name: string | null
    released_at: string | null
    released_by_name: string | null
    tread_in: number[]
    tread_out: number[] | null
    location_code: string
    condition_in: string | null
    condition_out: string | null
  }[]
  photos: { id: string; caption: string | null; created_at: string }[]
  events: { id: string; kind: string; label: string; user_name: string | null; at: string }[]
  charges: {
    id: string
    description: string
    amount: number
    status: 'unpaid' | 'paid' | 'cancelled'
    due_date: string | null
    invoice_id: string | null
  }[]
  threshold: number
  bookingPath: string | null
}

type Mode = null | 'edit' | 'release' | 'receive' | 'move' | 'condition' | 'service' | 'note'
const treadStr = (t: number[] | null | undefined) =>
  t?.length ? t.map(n => String(n).replace('.', ',')).join(' / ') + ' mm' : '—'

export default function SetCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  const overview = useOverview(activeCompany?.id)
  const [card, setCard] = useState<Card_ | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<SetFormValue | null>(null)
  const [locationId, setLocationId] = useState('')
  const [tread, setTread] = useState<string[]>([])
  const [condition, setCondition] = useState<Condition>('good')
  const [text, setText] = useState('')
  const [price, setPrice] = useState('')
  const [until, setUntil] = useState('')
  const [channel, setChannel] = useState<Channel | ''>('')
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(card?.set), '/przechowalnia/komplety')

  const load = useCallback(() => {
    api<Card_>(`/api/przechowalnia/sets/${id}`)
      .then(setCard)
      .catch(e => {
        toast.error((e as Error).message)
        setLoadError((e as Error).message)
      })
  }, [id])
  useEffect(load, [load])

  const open = (m: Mode) => {
    if (!card) return
    setMode(m)
    setForm(setToForm(card.set as unknown as Record<string, unknown>))
    setLocationId(card.set.location_id ?? '')
    setTread(
      Array.from({ length: card.set.quantity }, (_, i) =>
        card.set.tread_mm[i] !== undefined ? String(card.set.tread_mm[i]).replace('.', ',') : '',
      ),
    )
    setCondition(card.set.condition as Condition)
    setText('')
    setPrice('')
    setUntil('')
  }

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      toast.success(T.saved)
      setMode(null)
      load()
      overview.reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const action = (body: Record<string, unknown>) =>
    run(() => api(`/api/przechowalnia/sets/${id}`, { method: 'POST', body: JSON.stringify(body) }))
  const treadBody = () => tread.filter(t => t.trim() !== '')

  const sendMessage = async (kind: 'receipt' | 'release' | 'replacement') => {
    setBusy(true)
    try {
      const r = await api<{ sent: boolean; open_url?: string | null; channel: Channel }>(
        `/api/przechowalnia/sets/${id}/message`,
        { method: 'POST', body: JSON.stringify({ kind, channel: channel || null }) },
      )
      if (r.open_url) window.open(r.open_url, '_blank')
      else toast.success(`${T.saved} (${T.channel[r.channel]})`)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const error = await uploadSetPhotos(id, Array.from(files).slice(0, 10), T.card.photoTooBig)
    setBusy(false)
    if (error) toast.error(error)
    load()
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!card) return <RecordLoading error={loadError} backHref="/przechowalnia/komplety" />
  const s = card.set
  const stored = s.status === 'stored'
  const age = dotAgeYears(s.dot)
  const m = minTread(s.tread_mm)

  return (
    <Page>
      <TiresHeader
        title={`${T.print.set} ${s.number}`}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/przechowalnia/komplety/${id}/druk?typ=etykieta`}>
                <QrCode className="mr-1.5 h-4 w-4" /> {T.card.label}
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/przechowalnia/komplety/${id}/druk?typ=${stored ? 'przyjecie' : 'wydanie'}`}>
                <Printer className="mr-1.5 h-4 w-4" /> {stored ? T.card.receipt : T.card.releaseDoc}
              </Link>
            </Button>
          </>
        }
      />
      <Link
        href="/przechowalnia/komplety"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> {T.tabs.sets}
      </Link>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-center gap-2">
            <SeasonBadge season={s.season} />
            <StatusBadge status={s.status} />
            {s.needs_replacement && <Badge className="bg-red-100 text-red-800">{T.sets.replace}</Badge>}
            {s.tpms && <Badge variant="outline">{T.card.tpmsYes}</Badge>}
          </CardHeader>
          <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <Info label={T.sets.customer}>
              {card.customer && (
                <Link className="underline" href={`/przechowalnia/klienci/${card.customer.id}`}>
                  {card.customer.name}
                </Link>
              )}
              <span className="block text-xs text-muted-foreground">
                {[card.customer?.phone, card.customer?.email].filter(Boolean).join(' · ')}
              </span>
            </Info>
            <Info label={T.sets.vehicle}>
              {card.vehicle
                ? `${card.vehicle.plate} ${[card.vehicle.make, card.vehicle.model].filter(Boolean).join(' ')}`
                : '—'}
            </Info>
            <Info label={T.sets.tires}>
              {[`${s.quantity} ${T.print.pieces}`, s.brand, s.model, s.size].filter(Boolean).join(' · ')}
            </Info>
            <Info label={T.form.dot}>
              {s.dot || '—'}
              {age !== null && <span className="text-muted-foreground"> ({T.form.dotAge(age)})</span>}
            </Info>
            <Info label={T.form.tread}>
              <span className={m !== null && m < card.threshold ? 'text-red-600' : ''}>{treadStr(s.tread_mm)}</span>
            </Info>
            <Info label={T.form.condition}>
              {T.condition[s.condition as Condition]}
              {s.damages && <span className="block text-xs text-muted-foreground">{s.damages}</span>}
            </Info>
            <Info label={T.form.rims}>
              {T.rims[s.rims as 'none']}
              {s.rims_info && <span className="block text-xs text-muted-foreground">{s.rims_info}</span>}
            </Info>
            <Info label={T.form.tpms}>{s.tpms ? `${T.yes}${s.tpms_info ? ` – ${s.tpms_info}` : ''}` : T.no}</Info>
            <Info label={T.card.location}>
              <span className="font-mono text-base font-semibold">
                {stored ? card.location?.code || T.sets.noPlace : '—'}
              </span>
            </Info>
            <Info label={T.form.storageUntil}>{stored ? fmtDate(s.storage_until) : '—'}</Info>
            {s.notes && (
              <div className="sm:col-span-2">
                <Info label={T.form.notes}>{s.notes}</Info>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.card.actions}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {stored ? (
              <>
                <Button onClick={() => open('release')}>{T.card.release}</Button>
                <Button variant="outline" onClick={() => open('move')}>
                  {T.card.move}
                </Button>
              </>
            ) : (
              s.status === 'released' && <Button onClick={() => open('receive')}>{T.card.receiveAgain}</Button>
            )}
            <Button variant="outline" onClick={() => open('condition')}>
              {T.card.condition}
            </Button>
            <Button variant="outline" onClick={() => open('service')}>
              {T.card.service}
            </Button>
            <Button variant="outline" onClick={() => open('note')}>
              {T.card.note}
            </Button>
            <Button variant="outline" onClick={() => open('edit')}>
              {T.edit}
            </Button>
            <div className="mt-2 space-y-2 rounded-md border p-2">
              <select className={selectCls} value={channel} onChange={e => setChannel(e.target.value as Channel)}>
                <option value="">
                  {T.customers.channel}: {card.customer ? T.channel[card.customer.preferred_channel] : ''}
                </option>
                {(['sms', 'email', 'whatsapp'] as const).map(c => (
                  <option key={c} value={c}>
                    {T.channel[c]}
                  </option>
                ))}
              </select>
              <Button
                className="w-full"
                variant="secondary"
                disabled={busy}
                onClick={() => sendMessage(stored ? 'receipt' : 'release')}
              >
                <Send className="mr-1.5 h-4 w-4" /> {T.card.sendConfirmation}
              </Button>
              {s.needs_replacement && (
                <Button
                  className="w-full"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => sendMessage('replacement')}
                >
                  {T.card.notifyReplace}
                </Button>
              )}
            </div>
            {s.status !== 'disposed' && (
              <Button
                variant="ghost"
                className="text-red-600"
                onClick={() => window.confirm(T.card.disposeConfirm) && action({ action: 'dispose' })}
              >
                {T.card.dispose}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {mode && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">
              {
                {
                  edit: T.form.editTitle,
                  release: T.card.releaseTitle,
                  receive: T.card.receiveAgainTitle,
                  move: T.card.moveTitle,
                  condition: T.card.conditionTitle,
                  service: T.card.serviceTitle,
                  note: T.card.note,
                }[mode]
              }
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {mode === 'edit' && form && <SetFields v={form} onChange={setForm} threshold={card.threshold} />}
            {(mode === 'release' || mode === 'receive' || mode === 'condition') && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={T.form.tread}>
                  <div className="flex flex-wrap gap-2">
                    {tread.map((t, i) => (
                      <Input
                        key={i}
                        className="w-20"
                        inputMode="decimal"
                        value={t}
                        onChange={e => setTread(p => p.map((x, j) => (j === i ? e.target.value : x)))}
                      />
                    ))}
                  </div>
                </Field>
                <Field label={T.form.condition}>
                  <select
                    className={selectCls}
                    value={condition}
                    onChange={e => setCondition(e.target.value as Condition)}
                  >
                    {CONDITIONS.map(c => (
                      <option key={c} value={c}>
                        {T.condition[c]}
                      </option>
                    ))}
                  </select>
                </Field>
                {mode !== 'receive' && (
                  <div className="sm:col-span-2">
                    <Field label={mode === 'condition' ? T.form.damages : T.form.notes}>
                      <Input value={text} onChange={e => setText(e.target.value)} />
                    </Field>
                  </div>
                )}
              </div>
            )}
            {(mode === 'move' || mode === 'receive') && overview.data && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={T.form.place}>
                  <LocationSelect
                    locations={overview.data.locations}
                    sets={overview.data.sets}
                    value={locationId}
                    onChange={setLocationId}
                    exceptSetId={id}
                  />
                </Field>
                {mode === 'receive' && (
                  <Field label={T.form.storageUntil}>
                    <Input type="date" value={until} onChange={e => setUntil(e.target.value)} />
                  </Field>
                )}
              </div>
            )}
            {mode === 'service' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={T.card.serviceName}>
                  <Input placeholder={T.card.serviceNamePh} value={text} onChange={e => setText(e.target.value)} />
                </Field>
                <Field label={T.card.servicePrice}>
                  <Input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} />
                </Field>
              </div>
            )}
            {mode === 'note' && <Input value={text} onChange={e => setText(e.target.value)} />}
            <div className="flex gap-2">
              <Button
                disabled={busy}
                onClick={() => {
                  if (mode === 'edit' && form)
                    return run(() =>
                      api(`/api/przechowalnia/sets/${id}`, { method: 'PATCH', body: JSON.stringify(formToBody(form)) }),
                    )
                  if (mode === 'release')
                    return action({ action: 'release', tread_mm: treadBody(), condition, notes: text })
                  if (mode === 'receive')
                    return action({
                      action: 'receive',
                      tread_mm: treadBody(),
                      condition,
                      location_id: locationId || null,
                      ...(until ? { storage_until: until } : {}),
                    })
                  if (mode === 'move') return action({ action: 'move', location_id: locationId || null })
                  if (mode === 'condition')
                    return action({
                      action: 'condition',
                      tread_mm: treadBody(),
                      condition,
                      ...(text ? { damages: text } : {}),
                    })
                  if (mode === 'service') return action({ action: 'service', name: text, price })
                  if (mode === 'note') return action({ action: 'note', text })
                }}
              >
                {mode === 'release' ? T.card.releaseConfirm : T.save}
              </Button>
              <Button variant="ghost" onClick={() => setMode(null)}>
                {T.cancel}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">{T.form.photos}</CardTitle>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
            <Camera className="h-4 w-4" /> {T.card.photosAdd}
            <input
              type="file"
              accept="image/*"
              multiple
              capture="environment"
              className="hidden"
              onChange={e => upload(e.target.files)}
            />
          </label>
        </CardHeader>
        <CardContent>
          {card.photos.length === 0 ? (
            <p className="text-sm text-muted-foreground">{T.card.photosEmpty}</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {card.photos.map(p => (
                <div key={p.id} className="group relative">
                  <a href={`/api/przechowalnia/photos/${p.id}`} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/przechowalnia/photos/${p.id}`}
                      alt={fmtDateTime(p.created_at)}
                      className="aspect-square w-full rounded-md border object-cover"
                    />
                  </a>
                  <button
                    type="button"
                    className="absolute right-1 top-1 hidden rounded bg-white/90 p-1 text-red-600 group-hover:block"
                    onClick={() =>
                      window.confirm(T.confirmDelete) &&
                      run(() => api(`/api/przechowalnia/photos/${p.id}`, { method: 'DELETE' }))
                    }
                    aria-label={T.delete}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{T.card.stays}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{T.sets.season}</TableHead>
                <TableHead>{T.card.stayIn}</TableHead>
                <TableHead>{T.card.stayOut}</TableHead>
                <TableHead>{T.card.location}</TableHead>
                <TableHead>{T.form.tread}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {card.stays.map(st => (
                <TableRow key={st.id}>
                  <TableCell>{st.season_label}</TableCell>
                  <TableCell className="text-sm">
                    {fmtDateTime(st.received_at)}
                    <span className="block text-xs text-muted-foreground">{st.received_by_name}</span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {st.released_at ? (
                      fmtDateTime(st.released_at)
                    ) : (
                      <span className="text-emerald-700">{T.card.stillStored}</span>
                    )}
                    <span className="block text-xs text-muted-foreground">{st.released_by_name}</span>
                  </TableCell>
                  <TableCell className="font-mono">{st.location_code}</TableCell>
                  <TableCell className="text-xs">
                    {treadStr(st.tread_in)}
                    {st.tread_out && (
                      <span className="block text-muted-foreground">
                        {T.card.treadOut}: {treadStr(st.tread_out)}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.card.charges}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {card.charges.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
            {card.charges.map(c => (
              <div key={c.id} className="flex flex-wrap gap-2">
                <span>{c.description}</span>
                <span className="ml-auto font-medium">{money(c.amount)}</span>
                <Badge variant="outline">{T.chargeStatus[c.status]}</Badge>
              </div>
            ))}
            <Link href="/przechowalnia/rozliczenia" className="text-xs underline">
              {T.tabs.charges}
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.card.history}</CardTitle>
          </CardHeader>
          <CardContent className="max-h-96 space-y-1 overflow-y-auto text-sm">
            {card.events.map(e => (
              <div key={e.id} className="flex gap-2">
                <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDateTime(e.at)}</span>
                <span>{e.label}</span>
                {e.user_name && <span className="ml-auto text-xs text-muted-foreground">{e.user_name}</span>}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </Page>
  )
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div>{children}</div>
    </div>
  )
}
