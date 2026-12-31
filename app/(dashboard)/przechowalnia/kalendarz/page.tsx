'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarPlus, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate, fmtTime } from '@/lib/przechowalnia/country'
import {
  APPOINTMENT_KINDS,
  addDays,
  localDay,
  localToUtc,
  todayLocal,
  type AppointmentKind,
} from '@/lib/przechowalnia/core'
import {
  Field,
  MigrationNotice,
  Page,
  TiresHeader,
  selectCls,
  type AppointmentRow,
} from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'

function monday(date: string) {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
  return addDays(date, dow === 0 ? -6 : 1 - dow)
}

/** Kalendarz wymian: tydzień, prośby klientów z linku do potwierdzenia, planowanie wizyt. */
export default function CalendarPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data: ov, needsMigration } = useOverview(companyId)
  const [week, setWeek] = useState(() => monday(todayLocal()))
  const [rows, setRows] = useState<AppointmentRow[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [nf, setNf] = useState({
    date: todayLocal(),
    time: '09:00',
    duration_min: '30',
    kind: 'swap' as AppointmentKind,
    customer_id: '',
    plate: '',
    contact_name: '',
    contact_phone: '',
    notes: '',
  })

  const load = useCallback(() => {
    if (!companyId) return
    const from = localToUtc(week, '00:00')
    const to = localToUtc(addDays(week, 7), '00:00')
    api<{ appointments: AppointmentRow[] }>(
      `/api/przechowalnia/appointments?company_id=${companyId}&from=${from}&to=${to}`,
    )
      .then(r => setRows(r.appointments))
      .catch(e => toast.error((e as Error).message))
  }, [companyId, week])
  useEffect(load, [load])

  const cust = useMemo(() => new Map((ov?.customers ?? []).map(c => [c.id, c])), [ov])
  const requests = (ov?.appointments ?? []).filter(a => a.status === 'requested')
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))

  const patch = async (id: string, body: Record<string, unknown>) => {
    try {
      const r = await api<{ message?: { open_url?: string | null } | null }>(`/api/przechowalnia/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      if (r.message && 'open_url' in r.message && r.message.open_url) window.open(r.message.open_url, '_blank')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const add = async (force = false) => {
    try {
      await api('/api/przechowalnia/appointments', {
        method: 'POST',
        body: JSON.stringify({ ...nf, company_id: companyId, force }),
      })
      setAdding(false)
      setWeek(monday(nf.date))
      load()
    } catch (e) {
      if (!force && window.confirm(`${(e as Error).message}\n\n${T.calendar.add}?`)) return add(true)
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <TiresHeader
        title={T.calendar.title}
        subtitle={T.calendar.subtitle}
        actions={
          <Button onClick={() => setAdding(a => !a)}>
            <CalendarPlus className="mr-1.5 h-4 w-4" /> {T.calendar.add}
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      {adding && ov && (
        <Card className="border-primary">
          <CardContent className="grid items-end gap-3 pt-6 sm:grid-cols-4">
            <Field label={T.calendar.date}>
              <Input type="date" value={nf.date} onChange={e => setNf(p => ({ ...p, date: e.target.value }))} />
            </Field>
            <Field label={T.calendar.time}>
              <Input
                type="time"
                step={300}
                value={nf.time}
                onChange={e => setNf(p => ({ ...p, time: e.target.value }))}
              />
            </Field>
            <Field label={T.calendar.duration}>
              <Input
                inputMode="numeric"
                value={nf.duration_min}
                onChange={e => setNf(p => ({ ...p, duration_min: e.target.value }))}
              />
            </Field>
            <Field label={T.calendar.kind}>
              <select
                className={selectCls}
                value={nf.kind}
                onChange={e => setNf(p => ({ ...p, kind: e.target.value as AppointmentKind }))}
              >
                {APPOINTMENT_KINDS.map(k => (
                  <option key={k} value={k}>
                    {T.apptKind[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.calendar.customer}>
              <select
                className={selectCls}
                value={nf.customer_id}
                onChange={e =>
                  setNf(p => ({
                    ...p,
                    customer_id: e.target.value,
                    plate: ov.vehicles.find(v => v.customer_id === e.target.value)?.plate ?? p.plate,
                  }))
                }
              >
                <option value="">{T.form.pickCustomer}</option>
                {ov.customers
                  .filter(c => !c.archived)
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={T.calendar.plate}>
              <Input value={nf.plate} onChange={e => setNf(p => ({ ...p, plate: e.target.value.toUpperCase() }))} />
            </Field>
            {!nf.customer_id && (
              <Field label={T.calendar.contact}>
                <Input
                  placeholder={T.customers.phone}
                  value={nf.contact_phone}
                  onChange={e => setNf(p => ({ ...p, contact_phone: e.target.value }))}
                />
              </Field>
            )}
            <Field label={T.calendar.notes}>
              <Input value={nf.notes} onChange={e => setNf(p => ({ ...p, notes: e.target.value }))} />
            </Field>
            <Button onClick={() => add()}>{T.save}</Button>
          </CardContent>
        </Card>
      )}

      {requests.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader>
            <CardTitle className="text-base">{T.panel.requests}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {requests.map(a => (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {fmtDate(a.starts_at)} {fmtTime(a.starts_at)}
                </span>
                <span>{cust.get(a.customer_id ?? '')?.name ?? a.contact_name}</span>
                <span className="font-mono text-xs">{a.plate}</span>
                {a.notes && <span className="text-muted-foreground">{a.notes}</span>}
                <div className="ml-auto flex gap-1">
                  <Button size="sm" onClick={() => patch(a.id, { status: 'confirmed', notify: true })}>
                    {T.calendar.confirm}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => patch(a.id, { status: 'cancelled' })}>
                    {T.calendar.cancelVisit}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setWeek(w => addDays(w, -7))}>
          <ChevronLeft className="h-4 w-4" /> {T.calendar.prev}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setWeek(monday(todayLocal()))}>
          {T.calendar.today}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setWeek(w => addDays(w, 7))}>
          {T.calendar.next} <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="ml-2 text-sm text-muted-foreground">
          {fmtDate(week)} – {fmtDate(addDays(week, 6))}
        </span>
      </div>

      {!rows ? (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
          {days.map(d => {
            const list = rows.filter(a => localDay(a.starts_at) === d)
            return (
              <Card key={d} className={d === todayLocal() ? 'border-primary' : ''}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    {T.weekdays[new Date(`${d}T12:00:00Z`).getUTCDay()]} {fmtDate(d)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {list.map(a => (
                    <div
                      key={a.id}
                      className={`space-y-1 rounded border p-1.5 ${a.status === 'cancelled' ? 'opacity-40 line-through' : a.status === 'requested' ? 'border-amber-300 bg-amber-50 dark:bg-amber-500/10' : a.status === 'done' ? 'opacity-60' : ''}`}
                    >
                      <p className="font-semibold">
                        {fmtTime(a.starts_at)} · {T.apptKind[a.kind]}
                      </p>
                      <p>
                        {a.customer_id ? (
                          <Link className="underline" href={`/przechowalnia/klienci/${a.customer_id}`}>
                            {cust.get(a.customer_id)?.name}
                          </Link>
                        ) : (
                          a.contact_name || a.contact_phone
                        )}
                        {a.plate && <span className="font-mono"> {a.plate}</span>}
                      </p>
                      {a.source === 'client' && <Badge variant="outline">{T.calendar.fromClient}</Badge>}
                      {a.status !== 'cancelled' && a.status !== 'done' && (
                        <div className="flex gap-1">
                          {a.status === 'requested' && (
                            <button
                              type="button"
                              className="underline"
                              onClick={() => patch(a.id, { status: 'confirmed', notify: true })}
                            >
                              {T.calendar.confirm}
                            </button>
                          )}
                          <button type="button" className="underline" onClick={() => patch(a.id, { status: 'done' })}>
                            {T.calendar.done}
                          </button>
                          <button
                            type="button"
                            className="text-red-600 underline"
                            onClick={() => patch(a.id, { status: 'cancelled' })}
                          >
                            {T.calendar.cancelVisit}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {list.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </Page>
  )
}
