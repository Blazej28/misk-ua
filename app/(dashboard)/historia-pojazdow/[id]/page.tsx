'use client'

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, MessageCircle, Pencil, Plus, Printer, Trash2 } from 'lucide-react'
import { RecordLoading } from '@/components/ui/record-loading'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { dueState, KIND_LABEL, todayLocal, type EntryKind } from '@/lib/vehicle-history/core'
import {
  AddPhotos,
  carName,
  EntryForm,
  EntryPhotos,
  fmtDate,
  fmtKm,
  fmtMoney,
  MigrationNotice,
  Page,
  VhHeader,
  type Entry,
  type Photo,
  type Vehicle,
} from '@/components/historia-pojazdow/ui'

interface CardData {
  vehicle: Vehicle
  entries: Entry[]
  photos: Photo[]
}

/** Rodzaje usług, które zostają na aucie (folia, powłoka, wygłuszenie, zamontowane elementy…). */
const LASTING: EntryKind[] = ['wrap', 'coating', 'tint', 'underbody', 'soundproof', 'install']

const VEHICLE_FIELDS = [
  ['plate', 'Numer rejestracyjny'],
  ['make', 'Marka'],
  ['model', 'Model'],
  ['year', 'Rok produkcji'],
  ['color', 'Kolor'],
  ['vin', 'VIN'],
  ['customer_name', 'Klient'],
  ['customer_phone', 'Telefon klienta'],
  ['customer_email', 'E-mail klienta'],
] as const

/** Karta pojazdu: dane auta i klienta, trwałe usługi, cała historia ze zdjęciami przed i po. */
export default function VehicleCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [data, setData] = useState<CardData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editingEntry, setEditingEntry] = useState<string | null>(null)
  const [editingVehicle, setEditingVehicle] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.vehicle), '/historia-pojazdow')

  const load = useCallback(async () => {
    try {
      setData(await api<CardData>(`/api/historia-pojazdow/vehicles/${id}`))
    } catch (e) {
      const d = (e as Error & { data?: { needsMigration?: boolean } }).data
      if (d?.needsMigration) setNeedsMigration(true)
      else {
        toast.error((e as Error).message)
        setLoadError((e as Error).message)
      }
    }
  }, [id])
  useEffect(() => {
    void load()
  }, [load])

  const today = todayLocal()
  const summary = useMemo(() => {
    if (!data) return null
    const km = data.entries.find(e => e.mileage !== null)
    const lasting = data.entries.filter(e => LASTING.includes(e.kind))
    const spent = data.entries.reduce((a, e) => a + (e.price ? Number(e.price) : 0), 0)
    return { km, lasting, spent }
  }, [data])

  async function removeEntry(e: Entry) {
    if (!window.confirm(`Usunąć wpis „${KIND_LABEL[e.kind]}” z ${fmtDate(e.performed_on)} razem ze zdjęciami?`)) return
    try {
      await api(`/api/historia-pojazdow/entries/${e.id}`, { method: 'DELETE' })
      toast.success('Wpis usunięty.')
      await load()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  async function removeVehicle() {
    if (!data) return
    if (!window.confirm(`Usunąć pojazd ${data.vehicle.plate} z całą historią i zdjęciami? Tego nie da się cofnąć.`))
      return
    try {
      await api(`/api/historia-pojazdow/vehicles/${id}`, { method: 'DELETE' })
      router.push('/historia-pojazdow')
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!data)
    return (
      <Page>
        <MigrationNotice show={needsMigration} />
        {!needsMigration && <RecordLoading error={loadError} backHref="/historia-pojazdow" />}
      </Page>
    )
  const v = data.vehicle
  return (
    <Page>
      <VhHeader
        title={v.plate}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/historia-pojazdow">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Lista pojazdów
              </Link>
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" /> Drukuj historię
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Dodaj wpis
            </Button>
          </>
        }
      />
      <h2 className="hidden text-xl font-semibold print:block">Historia pojazdu {v.plate}</h2>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Pojazd i klient</CardTitle>
            {!editingVehicle && (
              <Button size="sm" variant="ghost" className="print:hidden" onClick={() => setEditingVehicle(true)}>
                <Pencil className="mr-1 h-4 w-4" /> Zmień
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {editingVehicle ? (
              <VehicleForm
                vehicle={v}
                onCancel={() => setEditingVehicle(false)}
                onSaved={async () => {
                  setEditingVehicle(false)
                  await load()
                }}
                onDelete={removeVehicle}
              />
            ) : (
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <Row label="Pojazd" value={carName(v)} />
                <Row label="VIN" value={v.vin} />
                <Row label="Klient" value={v.customer_name} />
                <Row label="Telefon" value={v.customer_phone} />
                <Row label="E-mail" value={v.customer_email} />
                <Row label="Uwagi" value={v.notes} />
              </dl>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">W skrócie</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>
              Ostatni przebieg:{' '}
              <b>{summary?.km ? `${fmtKm(summary.km.mileage)} (${fmtDate(summary.km.performed_on)})` : '–'}</b>
            </p>
            <p>
              Wpisów w historii: <b>{data.entries.length}</b>
            </p>
            {summary && summary.spent > 0 && (
              <p>
                Usługi razem: <b>{fmtMoney(summary.spent)}</b>
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {summary && summary.lasting.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Na aucie: folie, powłoki, wygłuszenie, zamontowane elementy</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {summary.lasting.map(e => (
              <p key={e.id}>
                <b>{KIND_LABEL[e.kind]}</b> · {fmtDate(e.performed_on)}
                {e.products ? ` · ${e.products}` : ''}
                {e.warranty_until && (
                  <span className={dueState(e.warranty_until, today) === 'overdue' ? 'text-muted-foreground' : ''}>
                    {' '}
                    · gwarancja do {fmtDate(e.warranty_until)}
                  </span>
                )}
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {adding && (
        <Card className="border-primary print:hidden">
          <CardHeader>
            <CardTitle className="text-base">Nowy wpis w historii {v.plate}</CardTitle>
          </CardHeader>
          <CardContent>
            <EntryForm
              vehicleId={v.id}
              onCancel={() => setAdding(false)}
              onSaved={async () => {
                setAdding(false)
                await load()
              }}
            />
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {data.entries.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Brak wpisów. Dodaj pierwszy przyciskiem „Dodaj wpis” albo wyślij na WhatsAppie zdjęcie z podpisem „{v.plate}{' '}
            mycie przed”.
          </p>
        )}
        {data.entries.map(e => (
          <Card key={e.id} className="break-inside-avoid">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
              <div>
                <CardTitle className="text-base">
                  {fmtDate(e.performed_on)} · {KIND_LABEL[e.kind]}
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {[fmtKm(e.mileage), e.price !== null ? fmtMoney(e.price) : null, e.created_by_name]
                    .filter(Boolean)
                    .join(' · ')}
                  {e.source === 'whatsapp' && (
                    <Badge variant="outline" className="ml-2 gap-1 text-[10px]">
                      <MessageCircle className="h-3 w-3" /> WhatsApp
                    </Badge>
                  )}
                </p>
              </div>
              <div className="flex gap-1 print:hidden">
                <Button size="sm" variant="ghost" onClick={() => setEditingEntry(editingEntry === e.id ? null : e.id)}>
                  <Pencil className="h-4 w-4" />
                  <span className="sr-only">Zmień wpis</span>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => removeEntry(e)}>
                  <Trash2 className="h-4 w-4" />
                  <span className="sr-only">Usuń wpis</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {editingEntry === e.id ? (
                <EntryForm
                  vehicleId={v.id}
                  entry={e}
                  onCancel={() => setEditingEntry(null)}
                  onSaved={async () => {
                    setEditingEntry(null)
                    await load()
                  }}
                />
              ) : (
                <>
                  {e.description && <p className="whitespace-pre-line">{e.description}</p>}
                  {e.products && (
                    <p>
                      <span className="text-muted-foreground">Produkty / elementy: </span>
                      {e.products}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-3 text-xs">
                    {e.invoice_number && <span>Faktura / rachunek: {e.invoice_number}</span>}
                    {e.warranty_until && <span>Gwarancja do {fmtDate(e.warranty_until)}</span>}
                    {e.next_visit_on && (
                      <span
                        className={dueState(e.next_visit_on, today) === 'overdue' ? 'font-medium text-red-600' : ''}
                      >
                        Następna wizyta: {fmtDate(e.next_visit_on)}
                      </span>
                    )}
                  </div>
                </>
              )}
              <EntryPhotos photos={data.photos.filter(p => p.entry_id === e.id)} canEdit onChanged={load} />
              <AddPhotos entryId={e.id} onDone={load} />
            </CardContent>
          </Card>
        ))}
      </div>
    </Page>
  )
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null
  return (
    <div className="flex gap-2">
      <dt className="text-muted-foreground">{label}:</dt>
      <dd className="whitespace-pre-line">{value}</dd>
    </div>
  )
}

function VehicleForm({
  vehicle,
  onCancel,
  onSaved,
  onDelete,
}: {
  vehicle: Vehicle
  onCancel: () => void
  onSaved: () => void
  onDelete: () => void
}) {
  const [f, setF] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = { notes: vehicle.notes ?? '' }
    for (const [k] of VEHICLE_FIELDS) o[k] = vehicle[k] === null || vehicle[k] === undefined ? '' : String(vehicle[k])
    return o
  })
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await api(`/api/historia-pojazdow/vehicles/${vehicle.id}`, { method: 'PATCH', body: JSON.stringify(f) })
      toast.success('Zapisane.')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {VEHICLE_FIELDS.map(([k, label]) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`vh-v-${k}`}>{label}</Label>
            <Input id={`vh-v-${k}`} value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} />
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor="vh-v-notes">Uwagi</Label>
        <Textarea
          id="vh-v-notes"
          rows={2}
          value={f.notes}
          onChange={e => setF(x => ({ ...x, notes: e.target.value }))}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy}>
          {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Anuluj
        </Button>
        <Button variant="ghost" className="ml-auto text-red-600" onClick={onDelete}>
          <Trash2 className="mr-1 h-4 w-4" /> Usuń pojazd
        </Button>
      </div>
    </div>
  )
}
