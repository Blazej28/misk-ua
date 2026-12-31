'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { scrollPageToTop } from '@/lib/page-scroll'
import Link from 'next/link'
import { CalendarPlus, ChevronLeft, ChevronRight, Send } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { addDays, localDay, localToUtc, todayLocal } from '@/lib/przechowalnia/core'
import { localTime } from '@/lib/bookings/core'
import { T, fmtDayLong } from '@/lib/bookings/texts'
import { ProposeForm, type ProposePrefill } from '@/components/wizyty/propose-form'
import {
  BookingsHeader,
  CustomerFields,
  Field,
  MessageOutcome,
  MigrationNotice,
  Page,
  emptyCustomer,
  selectCls,
  useCatalog,
  type ApptRow,
  type Catalog,
  type MessageResult,
  type SlotRow,
  type TireRow,
} from '@/components/wizyty/ui'

const STATUS_CLASS: Record<ApptRow['status'], string> = {
  confirmed: 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200',
  done: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200',
  cancelled: 'bg-slate-100 text-slate-500',
  no_show: 'bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-200',
}

/** Wolne godziny wybranego dnia (przyciski) – dla nowej wizyty i przełożenia. */
function FreeTimes({
  companyId,
  serviceId,
  resourceId,
  date,
  minutes,
  exclude,
  value,
  onPick,
}: {
  companyId: string
  serviceId: string
  resourceId: string
  date: string
  minutes?: number
  exclude?: string
  value: string
  onPick: (s: SlotRow) => void
}) {
  const [slots, setSlots] = useState<SlotRow[] | null>(null)
  useEffect(() => {
    const qs = new URLSearchParams({ company_id: companyId, date })
    if (serviceId) qs.set('service_id', serviceId)
    if (resourceId) qs.set('resource_id', resourceId)
    if (minutes) qs.set('minutes', String(minutes))
    if (exclude) qs.set('exclude', exclude)
    setSlots(null)
    api<{ slots: SlotRow[] }>(`/api/wizyty/slots?${qs}`)
      .then(r => setSlots(r.slots))
      .catch(e => toast.error((e as Error).message))
  }, [companyId, serviceId, resourceId, date, minutes, exclude])
  if (!slots) return <p className="text-sm text-muted-foreground">{T.loading}</p>
  if (!slots.length) return <p className="text-sm text-muted-foreground">{T.calendar.noFree}</p>
  return (
    <div className="flex flex-wrap gap-1.5">
      {slots.map(s => {
        const t = localTime(s.start)
        return (
          <button
            key={s.start}
            type="button"
            onClick={() => onPick(s)}
            className={`rounded border px-2 py-1 text-xs ${value === t ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
          >
            {t}
          </button>
        )
      })}
    </div>
  )
}

function NewVisit({
  companyId,
  catalog,
  date,
  onSaved,
}: {
  companyId: string
  catalog: Catalog
  date: string
  onSaved: (d: string) => void
}) {
  const [v, setV] = useState({
    ...emptyCustomer,
    service_id: catalog.services.find(s => s.active)?.id ?? '',
    resource_id: '',
    date,
    time: '',
    duration_min: '30',
    notes: '',
    notify: true,
    outside: false,
  })
  const [msg, setMsg] = useState<MessageResult | null>(null)
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const save = async () => {
    try {
      const r = await api<{ message: MessageResult | null }>('/api/wizyty/appointments', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          ...v,
          service_id: v.service_id || null,
          resource_id: v.resource_id || null,
          outside_hours: v.outside,
        }),
      })
      setMsg(r.message)
      toast.success(T.saved)
      onSaved(v.date)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-base">{T.calendar.newVisit}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid items-end gap-3 sm:grid-cols-4">
          <Field label={T.calendar.service}>
            <select
              className={selectCls}
              value={v.service_id}
              onChange={e => set({ service_id: e.target.value, time: '' })}
            >
              <option value="">{T.calendar.noService}</option>
              {catalog.services
                .filter(s => s.active)
                .map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.duration_min} {T.minutes})
                  </option>
                ))}
            </select>
          </Field>
          {!v.service_id && (
            <Field label={T.calendar.duration}>
              <input
                className={selectCls}
                inputMode="numeric"
                value={v.duration_min}
                onChange={e => set({ duration_min: e.target.value })}
              />
            </Field>
          )}
          {catalog.resources.some(r => r.active) && (
            <Field label={T.calendar.resource}>
              <select
                className={selectCls}
                value={v.resource_id}
                onChange={e => set({ resource_id: e.target.value, time: '' })}
              >
                <option value="">{T.calendar.anyResource}</option>
                {catalog.resources
                  .filter(r => r.active)
                  .map(r => (
                    <option key={r.id} value={r.id}>
                      {T.resourceKind[r.kind]}: {r.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <Field label={T.calendar.date}>
            <input
              type="date"
              className={selectCls}
              value={v.date}
              onChange={e => set({ date: e.target.value, time: '' })}
            />
          </Field>
        </div>
        <Field label={T.calendar.freeTimes}>
          {v.outside ? (
            <input
              type="time"
              step={300}
              className={`${selectCls} max-w-40`}
              value={v.time}
              onChange={e => set({ time: e.target.value })}
            />
          ) : (
            <FreeTimes
              companyId={companyId}
              serviceId={v.service_id}
              resourceId={v.resource_id}
              date={v.date}
              minutes={Number(v.duration_min) || 30}
              value={v.time}
              onPick={s => set({ time: localTime(s.start), resource_id: v.resource_id || s.resource_id || '' })}
            />
          )}
        </Field>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={v.outside} onChange={e => set({ outside: e.target.checked })} />{' '}
          {T.calendar.outside}
        </label>
        <div className="grid items-end gap-3 sm:grid-cols-4">
          <CustomerFields v={v} set={set} />
        </div>
        <Field label={T.calendar.notes}>
          <textarea
            className="min-h-16 w-full rounded-md border border-input bg-background p-2 text-sm"
            value={v.notes}
            onChange={e => set({ notes: e.target.value })}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.notify} onChange={e => set({ notify: e.target.checked })} />{' '}
            {T.calendar.notify}
          </label>
          <Button onClick={save} disabled={!v.time}>
            {T.calendar.saveVisit}
          </Button>
        </div>
        <MessageOutcome message={msg} />
      </CardContent>
    </Card>
  )
}

function Visit({
  a,
  catalog,
  companyId,
  onChanged,
  onPropose,
}: {
  a: ApptRow
  catalog: Catalog
  companyId: string
  onChanged: () => void
  onPropose: (p: ProposePrefill) => void
}) {
  const [moving, setMoving] = useState(false)
  const [mv, setMv] = useState({ date: localDay(a.starts_at), time: '', resource_id: '' })
  const [msg, setMsg] = useState<MessageResult | null>(null)
  const patch = async (body: Record<string, unknown>) => {
    try {
      const r = await api<{ message?: MessageResult | null }>(`/api/wizyty/appointments/${a.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      setMsg(r.message ?? null)
      setMoving(false)
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const cancel = () => {
    const reason = window.prompt(T.calendar.cancelReason) ?? null
    if (reason === null) return
    patch({
      action: 'cancel',
      reason,
      notify: !!(a.customer_phone || a.customer_email) && window.confirm(T.calendar.notifyCancel),
    })
  }
  const svc = catalog.services.find(s => s.id === a.service_id)
  const minutes = Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000)
  return (
    <div className={`space-y-2 rounded-md border p-3 text-sm ${a.status === 'cancelled' ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          {localTime(a.starts_at)}–{localTime(a.ends_at)} · {a.service_name ?? svc?.name ?? `${minutes} ${T.minutes}`}
        </span>
        <Badge className={STATUS_CLASS[a.status]}>{T.status[a.status]}</Badge>
      </div>
      <p>
        {a.customer_name ?? T.none}{' '}
        {a.customer_phone && <span className="text-muted-foreground">· {a.customer_phone}</span>}
        {(a.customer_phone || a.customer_email) && (
          <Link
            className="ml-2 text-xs text-primary underline"
            href={`/wizyty/klienci?${a.customer_phone ? `phone=${encodeURIComponent(a.customer_phone)}` : `name=${encodeURIComponent(a.customer_name ?? '')}`}`}
          >
            {T.calendar.history}
          </Link>
        )}
      </p>
      {a.notes && <p className="text-xs text-muted-foreground">{a.notes}</p>}
      {a.cancel_reason && <p className="text-xs text-muted-foreground">{a.cancel_reason}</p>}
      <p className="text-xs text-muted-foreground">{T.source[a.source] ?? a.source}</p>
      {a.status === 'confirmed' && (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" onClick={() => patch({ action: 'done' })}>
            {T.calendar.done}
          </Button>
          <Button size="sm" variant="outline" onClick={() => patch({ action: 'no_show' })}>
            {T.calendar.noShow}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMoving(m => !m)}>
            {T.calendar.move}
          </Button>
          {(a.customer_phone || a.customer_email) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                onPropose({
                  customer_name: a.customer_name,
                  customer_phone: a.customer_phone,
                  customer_email: a.customer_email,
                  channel: a.channel,
                  service_id: a.service_id,
                  reschedule_of: a.id,
                })
              }
            >
              <Send className="mr-1 h-3.5 w-3.5" /> {T.calendar.proposeMove}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-red-600" onClick={cancel}>
            {T.calendar.cancelVisit}
          </Button>
        </div>
      )}
      {moving && (
        <div className="space-y-2 rounded-md bg-muted/50 p-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label={T.calendar.date}>
              <input
                type="date"
                className={selectCls}
                value={mv.date}
                onChange={e => setMv(p => ({ ...p, date: e.target.value, time: '' }))}
              />
            </Field>
            {catalog.resources.some(r => r.active) && (
              <Field label={T.calendar.resource}>
                <select
                  className={selectCls}
                  value={mv.resource_id}
                  onChange={e => setMv(p => ({ ...p, resource_id: e.target.value, time: '' }))}
                >
                  <option value="">{T.calendar.anyResource}</option>
                  {catalog.resources
                    .filter(r => r.active)
                    .map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
          </div>
          <FreeTimes
            companyId={companyId}
            serviceId={a.service_id ?? ''}
            resourceId={mv.resource_id}
            date={mv.date}
            minutes={minutes}
            exclude={a.id}
            value={mv.time}
            onPick={s =>
              patch({
                action: 'move',
                starts_at: s.start,
                resource_id: s.resource_id,
                notify: !!(a.customer_phone || a.customer_email),
              })
            }
          />
        </div>
      )}
      <MessageOutcome message={msg} />
    </div>
  )
}

/** Kalendarz wizyt: dzień podzielony na pracowników/stanowiska, wymiany z Przechowalni, nowa wizyta, propozycje terminów. */
export default function BookingsCalendarPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data: catalog, needsMigration } = useCatalog(companyId)
  const [date, setDate] = useState(todayLocal())
  const [rows, setRows] = useState<{ appointments: ApptRow[]; tires: TireRow[] } | null>(null)
  const [mode, setMode] = useState<'none' | 'new' | 'propose'>('none')
  const [prefill, setPrefill] = useState<ProposePrefill | undefined>()

  const load = useCallback(() => {
    if (!companyId) return
    const from = localToUtc(date, '00:00')
    const to = localToUtc(addDays(date, 1), '00:00')
    api<{ appointments: ApptRow[]; tires: TireRow[] }>(
      `/api/wizyty/appointments?company_id=${companyId}&from=${from}&to=${to}`,
    )
      .then(setRows)
      .catch(e => toast.error((e as Error).message))
  }, [companyId, date])
  useEffect(load, [load])

  const columns = useMemo(() => {
    const active = (catalog?.resources ?? []).filter(r => r.active)
    const cols: { id: string | null; title: string }[] = active.length
      ? active.map(r => ({ id: r.id, title: `${r.name}` }))
      : [{ id: null, title: T.calendar.day }]
    if (active.length && rows?.appointments.some(a => !a.resource_id || !active.some(r => r.id === a.resource_id)))
      cols.push({ id: '__other', title: T.none })
    return cols
  }, [catalog, rows])
  const inCol = (resourceId: string | null, colId: string | null) =>
    colId === null
      ? true
      : colId === '__other'
        ? !resourceId || !columns.some(c => c.id === resourceId)
        : resourceId === colId

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <BookingsHeader
        title={T.calendar.title}
        subtitle={T.calendar.subtitle}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setPrefill(undefined)
                setMode(m => (m === 'propose' ? 'none' : 'propose'))
              }}
            >
              <Send className="mr-1.5 h-4 w-4" /> {T.calendar.propose}
            </Button>
            <Button onClick={() => setMode(m => (m === 'new' ? 'none' : 'new'))}>
              <CalendarPlus className="mr-1.5 h-4 w-4" /> {T.calendar.newVisit}
            </Button>
          </>
        }
      />
      <MigrationNotice show={needsMigration} />
      {catalog && mode === 'new' && (
        <NewVisit
          companyId={companyId}
          catalog={catalog}
          date={date}
          onSaved={d => {
            setDate(d)
            load()
          }}
        />
      )}
      {catalog && mode === 'propose' && (
        <ProposeForm
          key={prefill?.reschedule_of ?? 'new'}
          companyId={companyId}
          catalog={catalog}
          prefill={prefill}
          onDone={load}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button aria-label="Poprzedni" size="icon" variant="outline" onClick={() => setDate(d => addDays(d, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <input
          type="date"
          className={`${selectCls} max-w-44`}
          value={date}
          onChange={e => e.target.value && setDate(e.target.value)}
        />
        <Button aria-label="Następny" size="icon" variant="outline" onClick={() => setDate(d => addDays(d, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button variant="ghost" onClick={() => setDate(todayLocal())}>
          {T.calendar.today}
        </Button>
        <span className="text-sm font-medium capitalize">{fmtDayLong(date)}</span>
      </div>
      {catalog && rows && (
        <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(260px, 1fr))` }}>
          {columns.map(col => {
            const list = rows.appointments.filter(a => inCol(a.resource_id, col.id))
            const tires = rows.tires.filter(t => (col.id === null ? true : t.resource_id === col.id))
            return (
              <Card key={col.id ?? 'all'}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{col.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {[...list.map(a => ({ t: a.starts_at, a })), ...tires.map(x => ({ t: x.starts_at, x }))]
                    .sort((p, q) => p.t.localeCompare(q.t))
                    .map(item =>
                      'a' in item && item.a ? (
                        <Visit
                          key={item.a.id}
                          a={item.a}
                          catalog={catalog}
                          companyId={companyId}
                          onChanged={load}
                          onPropose={p => {
                            setPrefill(p)
                            setMode('propose')
                            scrollPageToTop()
                          }}
                        />
                      ) : 'x' in item && item.x ? (
                        <Link
                          key={item.x.id}
                          href="/przechowalnia/kalendarz"
                          className="block rounded-md border border-dashed p-3 text-sm hover:bg-muted"
                        >
                          <span className="font-semibold">{localTime(item.x.starts_at)}</span> · {T.calendar.tire} ·{' '}
                          {item.x.contact_name ?? ''} {item.x.plate ?? ''}
                        </Link>
                      ) : null,
                    )}
                  {!list.length && !tires.length && <p className="text-sm text-muted-foreground">{T.calendar.empty}</p>}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </Page>
  )
}
