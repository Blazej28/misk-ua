'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, Camera, Car, FileText, ImagePlus, Loader2, Plus, Printer, Save, Trash2, X } from 'lucide-react'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { isStandardVin, type OfferVehicle } from '@/lib/invoicing/offers'
import {
  MAX_PROTOCOL_PHOTOS,
  PHOTO_STAGE_LABEL,
  PROTOCOL_STATUS_LABEL,
  type ProtocolPhoto,
  type ProtocolStatus,
  type ProtocolWork,
  type WorkProtocol,
} from '@/lib/invoicing/work-protocols'

type VehicleForm = {
  registration: string
  vin: string
  make: string
  model: string
  year: string
  color: string
  mileage: string
}
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const toForm = (v: OfferVehicle | null): VehicleForm => ({
  registration: s(v?.registration),
  vin: s(v?.vin),
  make: s(v?.make),
  model: s(v?.model),
  year: s(v?.year),
  color: s(v?.color),
  mileage: s(v?.mileage),
})

export default function ProtocolPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<ProtocolPhoto['stage'] | null>(null)
  const [p, setP] = useState<WorkProtocol | null>(null)
  const [offer, setOffer] = useState<{ id: string; number: string; invoice_id: string | null } | null>(null)
  const [works, setWorks] = useState<ProtocolWork[]>([])
  const [photos, setPhotos] = useState<ProtocolPhoto[]>([])
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(p), '/invoices/offers/protokoly')
  const [vehicle, setVehicle] = useState<VehicleForm>(toForm(null))
  const [head, setHead] = useState({
    work_date: '',
    status: 'draft' as ProtocolStatus,
    buyer_name: '',
    buyer_phone: '',
    buyer_email: '',
    handed_over_to: '',
    notes: '',
  })
  const fileRef = useRef<HTMLInputElement>(null)
  const stageRef = useRef<ProtocolPhoto['stage']>('after')

  useEffect(() => {
    api<{ protocol: WorkProtocol; offer: { id: string; number: string; invoice_id: string | null } | null }>(
      `/api/invoicing/work-protocols/${id}`,
    )
      .then(r => {
        const x = r.protocol
        setP(x)
        setOffer(r.offer)
        setWorks(x.works ?? [])
        setPhotos(x.photos ?? [])
        setVehicle(toForm(x.vehicle))
        setHead({
          work_date: x.work_date,
          status: x.status,
          buyer_name: s(x.buyer_name),
          buyer_phone: s(x.buyer_phone),
          buyer_email: s(x.buyer_email),
          handed_over_to: s(x.handed_over_to),
          notes: s(x.notes),
        })
      })
      .catch(e => toast.error((e as Error).message))
      .finally(() => setLoading(false))
  }, [id])

  const save = async (extra: Record<string, unknown> = {}): Promise<boolean> => {
    setSaving(true)
    try {
      const r = await api<{ protocol: WorkProtocol }>(`/api/invoicing/work-protocols/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...head, works, photos, vehicle, ...extra }),
      })
      setP(r.protocol)
      if (extra.status) setHead(h => ({ ...h, status: extra.status as ProtocolStatus }))
      toast.success('Zapisano protokół')
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setSaving(false)
    }
  }

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    const stage = stageRef.current
    setUploading(stage)
    try {
      for (const f of Array.from(files)) {
        const fd = new FormData()
        fd.append('file', f)
        fd.append('stage', stage)
        const res = await fetch(`/api/invoicing/work-protocols/${id}/photos`, { method: 'POST', body: fd })
        const j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error ?? 'Nie udało się dodać zdjęcia')
        setPhotos(j.photos)
      }
      toast.success('Dodano zdjęcia')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const pick = (stage: ProtocolPhoto['stage']) => {
    stageRef.current = stage
    fileRef.current?.click()
  }

  const remove = async () => {
    if (!window.confirm('Usunąć ten protokół?')) return
    try {
      await api(`/api/invoicing/work-protocols/${id}`, { method: 'DELETE' })
      router.push('/invoices/offers/protokoly')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (loading)
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  if (!p) return <p className="p-6 text-muted-foreground">Nie znaleziono protokołu.</p>

  const setV = (k: keyof VehicleForm, v: string) => setVehicle(x => ({ ...x, [k]: v }))
  const setW = (i: number, patch: Partial<ProtocolWork>) =>
    setWorks(prev => prev.map((w, k) => (k === i ? { ...w, ...patch } : w)))

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={e => upload(e.target.files)}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/invoices/offers/protokoly" aria-label="Wróć do protokołów">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">Protokół odbioru {p.number}</h1>
            {offer && (
              <Link href={`/invoices/offers/${offer.id}`} className="text-sm text-primary hover:underline">
                Z oferty {offer.number}
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={remove}>
            <Trash2 className="mr-1.5 h-4 w-4" /> Usuń
          </Button>
          <Button
            variant="outline"
            disabled={saving}
            onClick={async () => (await save()) && router.push(`/invoices/offers/protokoly/${id}/druk`)}
          >
            <Printer className="mr-1.5 h-4 w-4" /> Drukuj / PDF
          </Button>
          {offer && !offer.invoice_id && (
            <Button variant="outline" asChild>
              <Link href={`/invoices/new?oferta=${offer.id}`}>
                <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
              </Link>
            </Button>
          )}
          {head.status === 'draft' && (
            <Button variant="outline" disabled={saving} onClick={() => save({ status: 'done' })}>
              Auto wydane
            </Button>
          )}
          <Button disabled={saving} onClick={() => save()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Zapisz
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Klient i odbiór</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Klient</Label>
            <Input
              aria-label="Klient"
              value={head.buyer_name}
              onChange={e => setHead(h => ({ ...h, buyer_name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Telefon</Label>
            <Input
              aria-label="Telefon"
              value={head.buyer_phone}
              onChange={e => setHead(h => ({ ...h, buyer_phone: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Data</Label>
            <Input
              aria-label="Data"
              type="date"
              value={head.work_date}
              onChange={e => setHead(h => ({ ...h, work_date: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Auto odebrał(a)</Label>
            <Input
              aria-label="Auto odebrał(a)"
              value={head.handed_over_to}
              onChange={e => setHead(h => ({ ...h, handed_over_to: e.target.value }))}
              placeholder="Imię i nazwisko"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={head.status} onValueChange={v => setHead(h => ({ ...h, status: v as ProtocolStatus }))}>
              <SelectTrigger aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PROTOCOL_STATUS_LABEL) as ProtocolStatus[]).map(k => (
                  <SelectItem key={k} value={k}>
                    {PROTOCOL_STATUS_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Car className="h-4 w-4" /> Auto
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label>Nr rejestracyjny</Label>
            <Input
              aria-label="Nr rejestracyjny"
              value={vehicle.registration}
              onChange={e => setV('registration', e.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1.5 lg:col-span-2">
            <Label>VIN</Label>
            <Input
              aria-label="VIN"
              className="font-mono"
              maxLength={17}
              value={vehicle.vin}
              onChange={e => setV('vin', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
            {vehicle.vin && !isStandardVin(vehicle.vin) && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Sprawdź VIN: zwykle ma 17 znaków bez liter I, O i Q. Protokół zapiszesz i tak.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Przebieg przy odbiorze (km)</Label>
            <Input
              aria-label="Przebieg przy odbiorze (km)"
              inputMode="numeric"
              value={vehicle.mileage}
              onChange={e => setV('mileage', e.target.value.replace(/\D/g, ''))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Marka</Label>
            <Input aria-label="Marka" value={vehicle.make} onChange={e => setV('make', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Model</Label>
            <Input aria-label="Model" value={vehicle.model} onChange={e => setV('model', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Rok</Label>
            <Input
              aria-label="Rok"
              inputMode="numeric"
              value={vehicle.year}
              onChange={e => setV('year', e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Kolor</Label>
            <Input aria-label="Kolor" value={vehicle.color} onChange={e => setV('color', e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-base">Wykonane prace</CardTitle>
          <Button size="sm" variant="outline" onClick={() => setWorks(w => [...w, { name: '', done: true, note: '' }])}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj pracę
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {works.length === 0 && (
            <p className="text-sm text-muted-foreground">Brak prac. Dodaj, co zostało zrobione przy aucie.</p>
          )}
          {works.map((w, i) => (
            <div key={i} className="grid items-start gap-2 rounded-lg border p-2 sm:grid-cols-[auto_1fr_1fr_auto]">
              <label className="flex items-center gap-2 pt-2 text-sm">
                <input type="checkbox" checked={w.done} onChange={e => setW(i, { done: e.target.checked })} />
                <span className="sm:hidden">Wykonane</span>
              </label>
              <Input value={w.name} onChange={e => setW(i, { name: e.target.value })} placeholder="Praca" />
              <Input
                value={w.note ?? ''}
                onChange={e => setW(i, { note: e.target.value })}
                placeholder="Uwagi (np. folia 20%)"
              />
              <Button
                size="icon"
                variant="ghost"
                aria-label="Usuń pracę"
                onClick={() => setWorks(prev => prev.filter((_, k) => k !== i))}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Camera className="h-4 w-4" /> Zdjęcia auta ({photos.length}/{MAX_PROTOCOL_PHOTOS})
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            {(['before', 'after'] as const).map(stage => (
              <Button key={stage} size="sm" variant="outline" disabled={!!uploading} onClick={() => pick(stage)}>
                {uploading === stage ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <ImagePlus className="mr-1 h-4 w-4" />
                )}
                {PHOTO_STAGE_LABEL[stage]}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {photos.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Dodaj zdjęcia auta przed pracami i po nich. Na telefonie otworzy się aparat.
            </p>
          )}
          {(['before', 'after'] as const).map(stage => {
            const list = photos.map((ph, i) => ({ ph, i })).filter(x => x.ph.stage === stage)
            if (!list.length) return null
            return (
              <div key={stage} className="space-y-2">
                <p className="text-sm font-medium">{PHOTO_STAGE_LABEL[stage]}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {list.map(({ ph, i }) => (
                    <figure key={ph.url + i} className="space-y-1">
                      <div className="relative overflow-hidden rounded-lg border bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={ph.url}
                          alt={ph.label ?? PHOTO_STAGE_LABEL[stage]}
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <button
                          type="button"
                          aria-label="Usuń zdjęcie"
                          className="absolute right-1 top-1 rounded-full bg-background/90 p-1 shadow"
                          onClick={() => setPhotos(prev => prev.filter((_, k) => k !== i))}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <Input
                        className="h-8 text-xs"
                        value={ph.label ?? ''}
                        placeholder="Opis zdjęcia"
                        onChange={e =>
                          setPhotos(prev => prev.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))
                        }
                      />
                    </figure>
                  ))}
                </div>
              </div>
            )
          })}
          {photos.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Usunięcie zdjęcia i zmiany opisów zapisują się przyciskiem „Zapisz”.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Uwagi</CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            rows={3}
            value={head.notes}
            onChange={e => setHead(h => ({ ...h, notes: e.target.value }))}
            placeholder="Np. zalecenia dla klienta, uszkodzenia zauważone przy przyjęciu"
          />
        </CardContent>
      </Card>
    </div>
  )
}
