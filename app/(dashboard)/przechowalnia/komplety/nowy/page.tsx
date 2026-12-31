'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Camera, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { matchesQuery, treadThreshold, type TireSettings } from '@/lib/przechowalnia/core'
import { Field, MigrationNotice, Page, TiresHeader, selectCls } from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'
import { CustomerForm } from '@/components/przechowalnia/customer-form'
import {
  LocationSelect,
  SetFields,
  emptySet,
  formToBody,
  type SetFormValue,
} from '@/components/przechowalnia/set-fields'
import { shrinkAll, uploadSetPhotos } from '@/components/przechowalnia/shrink'
import { normPlate } from '@/lib/przechowalnia/core'
import { readingPatch, type TireReading } from '@/lib/przechowalnia/reading'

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
  const [reading, setReading] = useState(false)
  const recognizeInput = useRef<HTMLInputElement>(null)
  const draftId = sp.get('szkic')
  const [draft, setDraft] = useState<{
    id: string
    photo_count: number
    caption: string | null
    user_name: string | null
  } | null>(null)

  /** Uzupełnia pola z odczytu AI; zwraca liczbę uzupełnionych pól. */
  const applyReading = (r: TireReading, base: SetFormValue): number => {
    const patch = readingPatch(r)
    const next = { ...base, ...patch } as SetFormValue
    const qty = Math.min(12, Math.max(1, Number(next.quantity) || 4))
    next.tread_mm = Array.from({ length: qty }, (_, i) => next.tread_mm[i] ?? '')
    setV(next)
    if (r.plate && !vehicleId) setNewPlate(r.plate)
    return Object.keys(patch).filter(k => k !== 'with_rims').length
  }

  // Szkic przyjęcia ze zdjęć z WhatsAppa: odczyt AI, klient i rejestracja
  useEffect(() => {
    if (!companyId || !draftId) return
    api<{
      draft: {
        id: string
        customer_id: string | null
        plate: string | null
        caption: string | null
        user_name: string | null
        reading: TireReading
        photo_count: number
      }
    }>(`/api/przechowalnia/drafts/${draftId}`)
      .then(({ draft: d }) => {
        setDraft({ id: d.id, photo_count: d.photo_count, caption: d.caption, user_name: d.user_name })
        applyReading(d.reading, emptySet())
        if (d.customer_id) setCustomerId(d.customer_id)
        if (d.plate) setNewPlate(d.plate)
        if (d.caption) setV(prev => ({ ...prev, notes: prev.notes || d.caption || '' }))
        toast.info(T.photo.draftLoaded)
      })
      .catch(e => toast.error((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, draftId])

  const recognize = async (list: FileList | null) => {
    if (!list?.length || !companyId) return
    setReading(true)
    try {
      const shrunk = await shrinkAll(Array.from(list).slice(0, 4))
      setFiles(prev => [...prev, ...shrunk].slice(0, 10))
      const fd = new FormData()
      fd.append('company_id', companyId)
      shrunk.forEach(f => fd.append('file', f))
      const res = await fetch('/api/przechowalnia/recognize', { method: 'POST', body: fd })
      const json = (await res.json().catch(() => ({}))) as { reading?: TireReading; error?: string }
      if (!res.ok || !json.reading) throw new Error(json.error ?? T.photo.failed)
      if (!json.reading.is_tire) return void toast.error(T.photo.nothing)
      toast.success(T.photo.done(applyReading(json.reading, v)))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
      if (recognizeInput.current) recognizeInput.current.value = ''
    }
  }

  useEffect(() => {
    if (!companyId) return
    api<{ settings: TireSettings }>(`/api/przechowalnia/settings?company_id=${companyId}`)
      .then(r => setSettings(r.settings))
      .catch(() => {})
  }, [companyId])

  const customers = useMemo(
    () => (data?.customers ?? []).filter(c => !c.archived && matchesQuery([c.name, c.phone, c.email], custQ)),
    [data, custQ],
  )
  const vehicles = useMemo(() => (data?.vehicles ?? []).filter(x => x.customer_id === customerId), [data, customerId])
  useEffect(() => {
    // rejestracja ze zdjęcia/szkicu pasuje do pojazdu klienta → ten pojazd; jeden pojazd → ten
    const byPlate = newPlate ? vehicles.find(x => normPlate(x.plate) === normPlate(newPlate)) : null
    if (byPlate) setVehicleId(byPlate.id)
    else if (vehicles.length === 1 && !newPlate) setVehicleId(vehicles[0].id)
  }, [vehicles, newPlate])

  const submit = async () => {
    if (!customerId) return toast.error(T.err.customerRequired)
    setBusy(true)
    try {
      const r = await api<{ id: string; number: string }>('/api/przechowalnia/sets', {
        method: 'POST',
        body: JSON.stringify({
          ...formToBody(v),
          company_id: companyId,
          customer_id: customerId,
          vehicle_id: vehicleId || null,
          new_plate: vehicleId ? '' : newPlate,
          location_id: locationId || null,
          ...(until ? { storage_until: until } : {}),
          ...(draft ? { draft_id: draft.id } : {}),
        }),
      })
      if (files.length) {
        const error = await uploadSetPhotos(r.id, files, T.card.photoTooBig)
        if (error) toast.error(error)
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
                  <select
                    className={selectCls}
                    value={customerId}
                    onChange={e => (setCustomerId(e.target.value), setVehicleId(''))}
                  >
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
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">{T.sets.tires}</CardTitle>
              <div className="flex items-center gap-2">
                <input
                  ref={recognizeInput}
                  type="file"
                  accept="image/*"
                  multiple
                  capture="environment"
                  className="hidden"
                  onChange={e => recognize(e.target.files)}
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={reading}
                  onClick={() => recognizeInput.current?.click()}
                  title={T.photo.recognizeHint}
                >
                  {reading ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Camera className="mr-1.5 h-4 w-4" />
                  )}
                  {reading ? T.photo.reading : T.photo.recognize}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">{T.photo.recognizeHint}</p>
              {draft && draft.photo_count > 0 && (
                <div className="space-y-1 rounded-md border border-primary/40 p-2">
                  <p className="text-xs font-medium">
                    {T.photo.draftPhotos(draft.photo_count)}
                    {draft.user_name ? ` · ${draft.user_name}` : ''}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: draft.photo_count }, (_, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a
                        key={i}
                        href={`/api/przechowalnia/drafts/${draft.id}/photos/${i}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <img
                          src={`/api/przechowalnia/drafts/${draft.id}/photos/${i}`}
                          alt=""
                          className="h-20 w-20 rounded object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}
              <SetFields v={v} onChange={setV} threshold={settings ? treadThreshold(v.season, settings) : undefined} />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="grid gap-3 pt-6 sm:grid-cols-3">
              <Field label={T.form.place}>
                <LocationSelect
                  locations={data.locations}
                  sets={data.sets}
                  value={locationId}
                  onChange={setLocationId}
                />
              </Field>
              <Field
                label={T.form.storageUntil}
                hint={settings ? T.form.monthsHint(settings.storage_months) : undefined}
              >
                <Input type="date" value={until} onChange={e => setUntil(e.target.value)} />
              </Field>
              <Field label={T.form.photos}>
                <Input
                  type="file"
                  accept="image/*"
                  multiple
                  capture="environment"
                  onChange={e => {
                    const add = Array.from(e.target.files ?? [])
                    setFiles(prev => [...prev, ...add].slice(0, 10))
                  }}
                />
                {files.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">{T.photo.addedPhotos(files.length)}</p>
                )}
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
