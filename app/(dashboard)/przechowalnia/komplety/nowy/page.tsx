'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/components/invoicing/api'
import { T } from '@/lib/przechowalnia/texts'
import { matchesQuery, treadThreshold, type TireSettings } from '@/lib/przechowalnia/core'
import { Field, MigrationNotice, Page, TiresHeader, selectCls } from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'
import { CustomerForm } from '@/components/przechowalnia/customer-form'
import { LocationSelect, SetFields, emptySet, formToBody, type SetFormValue } from '@/components/przechowalnia/set-fields'

function Receive() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const sp = useSearchParams()
  const { data, needsMigration, reload } = useOverview(companyId)
  const [settings, setSettings] = useState<TireSettings | null>(null)
  const [customerId, setCustomerId] = useState(sp.get('klient') ?? '')
  const [custQ, setCustQ] = useState('')
  const [newCustomer, setNewCustomer] = useState(false)
  const [vehicleId, setVehicleId] = useState('')
  const [newPlate, setNewPlate] = useState('')
  const [v, setV] = useState<SetFormValue>(emptySet())
  const [locationId, setLocationId] = useState('')
  const [until, setUntil] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!companyId) return
    api<{ settings: TireSettings }>(`/api/przechowalnia/settings?company_id=${companyId}`).then(r => setSettings(r.settings)).catch(() => {})
  }, [companyId])

  const customers = useMemo(() => (data?.customers ?? []).filter(c => !c.archived && matchesQuery([c.name, c.phone, c.email], custQ)), [data, custQ])
  const vehicles = useMemo(() => (data?.vehicles ?? []).filter(x => x.customer_id === customerId), [data, customerId])
  useEffect(() => {
    if (vehicles.length === 1) setVehicleId(vehicles[0].id)
  }, [vehicles])

  const submit = async () => {
    if (!customerId) return toast.error(T.err.customerRequired)
    setBusy(true)
    try {
      const r = await api<{ id: string; number: string }>('/api/przechowalnia/sets', {
        method: 'POST',
        body: JSON.stringify({ ...formToBody(v), company_id: companyId, customer_id: customerId, vehicle_id: vehicleId || null, new_plate: newPlate, location_id: locationId || null, ...(until ? { storage_until: until } : {}) }),
      })
      if (files.length) {
        const fd = new FormData()
        files.forEach(f => fd.append('file', f))
        const res = await fetch(`/api/przechowalnia/sets/${r.id}/photos`, { method: 'POST', body: fd })
        if (!res.ok) toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? T.card.photoTooBig)
      }
      toast.success(`${T.saved}: ${r.number}`)
      router.push(`/przechowalnia/komplety/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <TiresHeader title={T.form.receiveTitle} />
      <MigrationNotice show={needsMigration} />
      {!data ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{T.form.customer}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {newCustomer ? (
                <CustomerForm
                  companyId={companyId}
                  withVehicle
                  onCancel={() => setNewCustomer(false)}
                  onSaved={id => {
                    setNewCustomer(false)
                    setCustomerId(id)
                    reload()
                  }}
                />
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input placeholder={T.searchPlaceholder} value={custQ} onChange={e => setCustQ(e.target.value)} />
                  <select className={selectCls} value={customerId} onChange={e => (setCustomerId(e.target.value), setVehicleId(''))}>
                    <option value="">{T.form.pickCustomer}</option>
                    {customers.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.phone ? ` · ${c.phone}` : ''}
                      </option>
                    ))}
                  </select>
                  <Button variant="outline" onClick={() => setNewCustomer(true)}>
                    {T.form.newCustomer}
                  </Button>
                </div>
              )}
              {customerId && !newCustomer && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={T.form.vehicle}>
                    <select className={selectCls} value={vehicleId} onChange={e => setVehicleId(e.target.value)}>
                      <option value="">{T.form.noVehicle}</option>
                      {vehicles.map(x => (
                        <option key={x.id} value={x.id}>
                          {x.plate} {[x.make, x.model].filter(Boolean).join(' ')}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {!vehicleId && (
                    <Field label={T.form.newPlate}>
                      <Input value={newPlate} onChange={e => setNewPlate(e.target.value.toUpperCase())} />
                    </Field>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{T.sets.tires}</CardTitle>
            </CardHeader>
            <CardContent>
              <SetFields v={v} onChange={setV} threshold={settings ? treadThreshold(v.season, settings) : undefined} />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="grid gap-3 pt-6 sm:grid-cols-3">
              <Field label={T.form.place}>
                <LocationSelect locations={data.locations} sets={data.sets} value={locationId} onChange={setLocationId} />
              </Field>
              <Field label={T.form.storageUntil} hint={settings ? T.form.monthsHint(settings.storage_months) : undefined}>
                <Input type="date" value={until} onChange={e => setUntil(e.target.value)} />
              </Field>
              <Field label={T.form.photos}>
                <Input type="file" accept="image/*" multiple capture="environment" onChange={e => setFiles(Array.from(e.target.files ?? []).slice(0, 10))} />
              </Field>
            </CardContent>
          </Card>

          <div className="flex gap-2">
            <Button size="lg" onClick={submit} disabled={busy || !customerId}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} {T.form.receive}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => router.back()}>
              {T.cancel}
            </Button>
          </div>
        </>
      )}
    </Page>
  )
}

export default function ReceivePage() {
  return (
    <Suspense fallback={null}>
      <Receive />
    </Suspense>
  )
}
