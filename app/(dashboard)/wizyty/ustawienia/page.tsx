'use client'

import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { RESOURCE_KINDS, type BookingSettings, type Hours, type ResourceKind } from '@/lib/bookings/core'
import { T } from '@/lib/bookings/texts'
import {
  BookingsHeader,
  Field,
  MigrationNotice,
  Page,
  selectCls,
  useCatalog,
  type Catalog,
  type ResourceRow,
  type ServiceRow,
} from '@/components/wizyty/ui'

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]

function HoursEdit({ value, onChange }: { value: Hours; onChange: (h: Hours) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex gap-1">
        {DAY_ORDER.map(d => {
          const on = value.days.includes(d)
          return (
            <button
              key={d}
              type="button"
              onClick={() =>
                onChange({ ...value, days: on ? value.days.filter(x => x !== d) : [...value.days, d].sort() })
              }
              className={`h-9 w-10 rounded-md border text-sm ${on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
            >
              {T.days[d]}
            </button>
          )
        })}
      </div>
      <Field label={T.settings.from}>
        <input
          type="time"
          className={selectCls}
          value={value.from}
          onChange={e => onChange({ ...value, from: e.target.value })}
        />
      </Field>
      <Field label={T.settings.to}>
        <input
          type="time"
          className={selectCls}
          value={value.to}
          onChange={e => onChange({ ...value, to: e.target.value })}
        />
      </Field>
    </div>
  )
}

function ServiceLine({
  s,
  catalog,
  companyId,
  onSaved,
}: {
  s: Partial<ServiceRow>
  catalog: Catalog
  companyId: string
  onSaved: () => void
}) {
  const [v, setV] = useState({
    name: s.name ?? '',
    duration_min: String(s.duration_min ?? 30),
    buffer_min: String(s.buffer_min ?? 0),
    price: s.price === null || s.price === undefined ? '' : String(s.price),
    resource_ids: s.resource_ids ?? [],
    active: s.active !== false,
  })
  const save = async () => {
    try {
      await api('/api/wizyty/catalog', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, type: 'service', id: s.id, ...v }),
      })
      toast.success(T.saved)
      onSaved()
      if (!s.id) setV(x => ({ ...x, name: '', price: '' }))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const del = async () => {
    if (!s.id || !window.confirm(T.confirmDelete)) return
    await api(`/api/wizyty/catalog?company_id=${companyId}&type=service&id=${s.id}`, { method: 'DELETE' }).catch(e =>
      toast.error((e as Error).message),
    )
    onSaved()
  }
  const active = catalog.resources.filter(r => r.active)
  return (
    <div
      className={`grid items-end gap-2 rounded-md border p-2 sm:grid-cols-[2fr_1fr_1fr_1fr_2fr_auto] ${v.active ? '' : 'opacity-60'}`}
    >
      <Field label={T.settings.serviceName}>
        <input className={selectCls} value={v.name} onChange={e => setV(x => ({ ...x, name: e.target.value }))} />
      </Field>
      <Field label={T.settings.duration}>
        <input
          className={selectCls}
          inputMode="numeric"
          value={v.duration_min}
          onChange={e => setV(x => ({ ...x, duration_min: e.target.value }))}
        />
      </Field>
      <Field label={T.settings.buffer}>
        <input
          className={selectCls}
          inputMode="numeric"
          value={v.buffer_min}
          onChange={e => setV(x => ({ ...x, buffer_min: e.target.value }))}
        />
      </Field>
      <Field label={T.settings.price}>
        <input
          className={selectCls}
          inputMode="decimal"
          value={v.price}
          onChange={e => setV(x => ({ ...x, price: e.target.value }))}
        />
      </Field>
      <Field label={T.settings.whoCan}>
        {active.length ? (
          <div className="flex flex-wrap gap-1">
            {active.map(r => {
              const on = v.resource_ids.includes(r.id)
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() =>
                    setV(x => ({
                      ...x,
                      resource_ids: on ? x.resource_ids.filter(i => i !== r.id) : [...x.resource_ids, r.id],
                    }))
                  }
                  className={`rounded border px-2 py-1 text-xs ${on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                >
                  {r.name}
                </button>
              )
            })}
            {!v.resource_ids.length && (
              <span className="self-center text-xs text-muted-foreground">({T.settings.allResources})</span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{T.settings.allResources}</span>
        )}
      </Field>
      <div className="flex gap-1">
        <Button size="sm" onClick={save} disabled={!v.name.trim()}>
          {s.id ? T.save : <Plus className="h-4 w-4" />}
        </Button>
        {s.id && (
          <Button aria-label="Usuń" size="sm" variant="ghost" onClick={del}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  )
}

function ResourceLine({
  r,
  catalog,
  companyId,
  onSaved,
}: {
  r: Partial<ResourceRow>
  catalog: Catalog
  companyId: string
  onSaved: () => void
}) {
  const [v, setV] = useState({
    name: r.name ?? '',
    kind: (r.kind ?? 'employee') as ResourceKind,
    employee_id: r.employee_id ?? '',
    hours: r.hours ?? null,
    active: r.active !== false,
  })
  const save = async () => {
    try {
      await api('/api/wizyty/catalog', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          type: 'resource',
          id: r.id,
          ...v,
          employee_id: v.employee_id || null,
        }),
      })
      toast.success(T.saved)
      onSaved()
      if (!r.id) setV(x => ({ ...x, name: '', employee_id: '' }))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const del = async () => {
    if (!r.id || !window.confirm(T.confirmDelete)) return
    await api(`/api/wizyty/catalog?company_id=${companyId}&type=resource&id=${r.id}`, { method: 'DELETE' }).catch(e =>
      toast.error((e as Error).message),
    )
    onSaved()
  }
  return (
    <div className={`space-y-2 rounded-md border p-2 ${v.active ? '' : 'opacity-60'}`}>
      <div className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_2fr_auto_auto]">
        <Field label={T.settings.kind}>
          <select
            className={selectCls}
            value={v.kind}
            onChange={e => setV(x => ({ ...x, kind: e.target.value as ResourceKind }))}
          >
            {RESOURCE_KINDS.map(k => (
              <option key={k} value={k}>
                {T.resourceKind[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={T.settings.resourceName}>
          <input
            className={selectCls}
            value={v.name}
            list={v.kind === 'employee' ? 'booking-employees' : undefined}
            onChange={e => {
              const emp = catalog.employees.find(x => x.name === e.target.value)
              setV(x => ({ ...x, name: e.target.value, employee_id: emp?.id ?? x.employee_id }))
            }}
          />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={!!v.hours}
            onChange={e => setV(x => ({ ...x, hours: e.target.checked ? (catalog.settings.hours ?? null) : null }))}
          />{' '}
          {T.settings.ownHours}
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={v.active} onChange={e => setV(x => ({ ...x, active: e.target.checked }))} />{' '}
          {T.settings.active}
        </label>
        <div className="flex gap-1">
          <Button size="sm" onClick={save} disabled={!v.name.trim()}>
            {r.id ? T.save : <Plus className="h-4 w-4" />}
          </Button>
          {r.id && (
            <Button aria-label="Usuń" size="sm" variant="ghost" onClick={del}>
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      {v.hours && <HoursEdit value={v.hours} onChange={h => setV(x => ({ ...x, hours: h }))} />}
    </div>
  )
}

/** Godziny pracy, propozycje, przypomnienia, usługi z czasem trwania i zasoby (pracownicy, stanowiska, urządzenia). */
export default function BookingSettingsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data: catalog, needsMigration, reload } = useCatalog(companyId)
  const [s, setS] = useState<BookingSettings | null>(null)
  useEffect(() => {
    if (catalog) setS(catalog.settings)
  }, [catalog])
  const save = async () => {
    try {
      await api('/api/wizyty/settings', { method: 'PUT', body: JSON.stringify({ company_id: companyId, ...s }) })
      toast.success(T.saved)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const num = (k: keyof BookingSettings, label: string) => (
    <Field label={label}>
      <input
        className={selectCls}
        inputMode="numeric"
        value={String(s?.[k] ?? '')}
        onChange={e => setS(x => (x ? { ...x, [k]: Number(e.target.value) || 0 } : x))}
      />
    </Field>
  )
  const reminder = (h: number, label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={!!s?.reminder_hours.includes(h)}
        onChange={e =>
          setS(x =>
            x
              ? {
                  ...x,
                  reminder_hours: e.target.checked ? [...x.reminder_hours, h] : x.reminder_hours.filter(y => y !== h),
                }
              : x,
          )
        }
      />{' '}
      {label}
    </label>
  )
  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <BookingsHeader title={T.settings.title} />
      <MigrationNotice show={needsMigration} />
      {catalog && s && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{T.settings.hours}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <HoursEdit value={s.hours} onChange={h => setS(x => (x ? { ...x, hours: h } : x))} />
              <div className="grid items-end gap-3 sm:grid-cols-3">
                {num('step_min', T.settings.step)}
                {num('lead_min', T.settings.lead)}
                {num('horizon_days', T.settings.horizon)}
                {num('offer_count', T.settings.offerCount)}
                {num('offer_valid_hours', T.settings.offerValid)}
                {num('cancel_until_hours', T.settings.cancelUntil)}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">{T.settings.reminders}</p>
                <div className="flex flex-wrap gap-4">
                  {reminder(24, T.settings.reminder24)}
                  {reminder(2, T.settings.reminder2)}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={s.ai_replies}
                  onChange={e => setS(x => (x ? { ...x, ai_replies: e.target.checked } : x))}
                />{' '}
                {T.settings.ai}
              </label>
              {catalog.tire_storage && (
                <Field label={T.settings.tireResource}>
                  <select
                    className={`${selectCls} max-w-md`}
                    value={s.tire_resource_id ?? ''}
                    onChange={e => setS(x => (x ? { ...x, tire_resource_id: e.target.value || null } : x))}
                  >
                    <option value="">{T.settings.tireNone}</option>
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
              <p className="text-xs text-muted-foreground">{T.settings.channels}</p>
              <Button onClick={save}>{T.save}</Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{T.settings.resources}</CardTitle>
              <p className="text-sm text-muted-foreground">{T.settings.resourcesHint}</p>
            </CardHeader>
            <CardContent className="space-y-2">
              <datalist id="booking-employees">
                {catalog.employees.map(e => (
                  <option key={e.id} value={e.name} />
                ))}
              </datalist>
              {catalog.resources.map(r => (
                <ResourceLine key={r.id} r={r} catalog={catalog} companyId={companyId} onSaved={reload} />
              ))}
              <ResourceLine
                key={`new-${catalog.resources.length}`}
                r={{}}
                catalog={catalog}
                companyId={companyId}
                onSaved={reload}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{T.settings.services}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {catalog.services.map(x => (
                <ServiceLine key={x.id} s={x} catalog={catalog} companyId={companyId} onSaved={reload} />
              ))}
              <ServiceLine
                key={`new-${catalog.services.length}`}
                s={{}}
                catalog={catalog}
                companyId={companyId}
                onSaved={reload}
              />
            </CardContent>
          </Card>
        </>
      )}
    </Page>
  )
}
