'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Camera, Car, FileText, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/http/client'
import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { shrinkImage } from '@/components/przechowalnia/shrink'
import {
  ENTRY_KINDS,
  KIND_LABEL,
  STAGE_LABEL,
  STAGES,
  todayLocal,
  type EntryKind,
  type Stage,
} from '@/lib/vehicle-history/core'

/** Typy wierszy z /api/historia-pojazdow (po stronie przeglądarki). */
export interface Vehicle {
  id: string
  plate: string
  make: string | null
  model: string | null
  year: number | null
  color: string | null
  vin: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  notes: string | null
  archived: boolean
  created_at: string
}
export interface Entry {
  id: string
  vehicle_id: string | null
  kind: EntryKind
  performed_on: string
  mileage: number | null
  description: string | null
  products: string | null
  price: number | null
  invoice_number: string | null
  warranty_until: string | null
  next_visit_on: string | null
  current_stage: Stage
  source: 'app' | 'whatsapp'
  created_by_name: string | null
  created_at: string
}
export interface Photo {
  id: string
  entry_id: string
  stage: Stage
  mime_type: string
  created_at: string
}

export const fmtDate = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(APP_LOCALE) : '')
export const fmtKm = (n: number | null) => (n === null ? '' : `${n.toLocaleString(APP_LOCALE)} km`)
export const fmtMoney = (n: number | null) =>
  n === null ? '' : Number(n).toLocaleString(APP_LOCALE, { style: 'currency', currency: HOME_CURRENCY })
export const carName = (v: Pick<Vehicle, 'make' | 'model' | 'year' | 'color'>) =>
  [v.make, v.model, v.year, v.color].filter(Boolean).join(' ')

export function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">{children}</div>
}

const TABS = [
  { href: '/historia-pojazdow', label: 'Pojazdy', exact: true },
  { href: '/historia-pojazdow/pracownicy', label: 'Pracownicy (WhatsApp)' },
]

export function VhHeader({ title, actions }: { title: string; actions?: React.ReactNode }) {
  const path = usePathname()
  return (
    <div className="space-y-3 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Car className="h-6 w-6 text-primary" /> {title}
        </h1>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      <nav className="flex gap-1 border-b">
        {TABS.map(t => {
          const on = t.exact ? path === t.href : path.startsWith(t.href)
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${on ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            >
              {t.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}

export function MigrationNotice({ show }: { show?: boolean }) {
  if (!show) return null
  return (
    <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      Moduł „Historia pojazdów” czeka na aktualizację bazy. Spróbuj ponownie za kilka minut.
    </p>
  )
}

/** Wysyła zdjęcia/pliki do wpisu – każde osobno (zmniejszone), żeby żadne żądanie nie przekroczyło limitu. */
export async function uploadEntryFiles(entryId: string, files: File[], stage: Stage): Promise<string | null> {
  for (const f of files) {
    const small = f.type === 'application/pdf' ? f : await shrinkImage(f)
    const fd = new FormData()
    fd.append('file', small)
    fd.append('stage', stage)
    const res = await fetch(`/api/historia-pojazdow/entries/${entryId}/photos`, { method: 'POST', body: fd })
    if (!res.ok)
      return ((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Nie udało się dodać pliku.'
  }
  return null
}

/** Miniatura zdjęcia (albo ikona PDF) z wyborem oznaczenia i usuwaniem. */
export function PhotoThumb({ photo, canEdit, onChanged }: { photo: Photo; canEdit: boolean; onChanged: () => void }) {
  const url = `/api/historia-pojazdow/photos/${photo.id}`
  const isPdf = photo.mime_type === 'application/pdf'
  return (
    <div className="w-32 space-y-1">
      <a href={url} target="_blank" rel="noreferrer" className="block">
        {isPdf ? (
          <div className="flex h-24 w-32 items-center justify-center rounded border bg-muted">
            <FileText className="h-8 w-8 text-muted-foreground" />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={STAGE_LABEL[photo.stage]}
            className="h-24 w-32 rounded border object-cover"
            loading="lazy"
          />
        )}
      </a>
      {canEdit && (
        <div className="flex items-center gap-1 print:hidden">
          <select
            aria-label="Oznaczenie zdjęcia"
            className="h-7 w-full rounded border bg-background px-1 text-xs"
            value={photo.stage}
            onChange={async e => {
              try {
                await api(`/api/historia-pojazdow/photos/${photo.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ stage: e.target.value }),
                })
                onChanged()
              } catch (err) {
                toast.error((err as Error).message)
              }
            }}
          >
            {STAGES.map(s => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Usuń zdjęcie"
            className="text-muted-foreground hover:text-red-600"
            onClick={async () => {
              if (!window.confirm('Usunąć to zdjęcie?')) return
              try {
                await api(`/api/historia-pojazdow/photos/${photo.id}`, { method: 'DELETE' })
                onChanged()
              } catch (err) {
                toast.error((err as Error).message)
              }
            }}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}

/** Zdjęcia wpisu: „Przed” i „Po” obok siebie, potem uszkodzenia, faktury i rachunki, inne. */
export function EntryPhotos({
  photos,
  canEdit,
  onChanged,
}: {
  photos: Photo[]
  canEdit: boolean
  onChanged: () => void
}) {
  if (!photos.length) return null
  const groups = STAGES.map(s => ({ stage: s, list: photos.filter(p => p.stage === s) })).filter(g => g.list.length)
  return (
    <div className="flex flex-wrap gap-4">
      {groups.map(g => (
        <div key={g.stage} className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{STAGE_LABEL[g.stage]}</p>
          <div className="flex flex-wrap gap-2">
            {g.list.map(p => (
              <PhotoThumb key={p.id} photo={p} canEdit={canEdit} onChanged={onChanged} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Przycisk „Dodaj zdjęcia” z wyborem oznaczenia (aparat w telefonie albo pliki z komputera). */
export function AddPhotos({ entryId, onDone }: { entryId: string; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<Stage>('after')
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex items-center gap-2 print:hidden">
      <select
        aria-label="Oznaczenie nowych zdjęć"
        className="h-8 rounded border bg-background px-2 text-sm"
        value={stage}
        onChange={e => setStage(e.target.value as Stage)}
      >
        {STAGES.map(s => (
          <option key={s} value={s}>
            {STAGE_LABEL[s]}
          </option>
        ))}
      </select>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Camera className="mr-1 h-4 w-4" />} Dodaj zdjęcia
      </Button>
      <input
        ref={ref}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={async e => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!files.length) return
          setBusy(true)
          const err = await uploadEntryFiles(entryId, files, stage)
          setBusy(false)
          if (err) toast.error(err)
          else toast.success('Zdjęcia dodane.')
          onDone()
        }}
      />
    </div>
  )
}

export interface EntryDraft {
  kind: EntryKind
  performed_on: string
  mileage: string
  description: string
  products: string
  price: string
  invoice_number: string
  warranty_until: string
  next_visit_on: string
}

export const emptyDraft = (): EntryDraft => ({
  kind: 'wash',
  performed_on: todayLocal(),
  mileage: '',
  description: '',
  products: '',
  price: '',
  invoice_number: '',
  warranty_until: '',
  next_visit_on: '',
})

export const draftOf = (e: Entry): EntryDraft => ({
  kind: e.kind,
  performed_on: e.performed_on,
  mileage: e.mileage === null ? '' : String(e.mileage),
  description: e.description ?? '',
  products: e.products ?? '',
  price: e.price === null ? '' : String(e.price),
  invoice_number: e.invoice_number ?? '',
  warranty_until: e.warranty_until ?? '',
  next_visit_on: e.next_visit_on ?? '',
})

/** Formularz wpisu: nowy (z wyborem zdjęć przed/po/uszkodzeń/faktury) albo zmiana istniejącego. */
export function EntryForm({
  vehicleId,
  entry,
  onCancel,
  onSaved,
}: {
  vehicleId: string
  entry?: Entry
  onCancel: () => void
  onSaved: () => void
}) {
  const [d, setD] = useState<EntryDraft>(entry ? draftOf(entry) : emptyDraft())
  const [files, setFiles] = useState<Record<Stage, File[]>>({
    before: [],
    after: [],
    damage: [],
    document: [],
    other: [],
  })
  const [busy, setBusy] = useState(false)
  const set =
    (k: keyof EntryDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setD(x => ({ ...x, [k]: e.target.value }))

  async function save() {
    setBusy(true)
    try {
      const body = { ...d, vehicle_id: vehicleId }
      const saved = entry
        ? await api<{ id: string }>(`/api/historia-pojazdow/entries/${entry.id}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          })
        : await api<{ id: string }>('/api/historia-pojazdow/entries', { method: 'POST', body: JSON.stringify(body) })
      for (const s of STAGES) {
        if (!files[s].length) continue
        const err = await uploadEntryFiles(saved.id, files[s], s)
        if (err) toast.error(err)
      }
      toast.success(entry ? 'Wpis zapisany.' : 'Wpis dodany do historii.')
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
        <div className="space-y-1">
          <Label htmlFor="vh-kind">Rodzaj usługi</Label>
          <select
            id="vh-kind"
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={d.kind}
            onChange={set('kind')}
          >
            {ENTRY_KINDS.map(k => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="vh-date">Data</Label>
          <Input id="vh-date" type="date" value={d.performed_on} onChange={set('performed_on')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="vh-km">Przebieg (km)</Label>
          <Input id="vh-km" inputMode="numeric" value={d.mileage} onChange={set('mileage')} placeholder="np. 123456" />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="vh-desc">Co zrobiono</Label>
        <Textarea
          id="vh-desc"
          rows={3}
          value={d.description}
          onChange={set('description')}
          placeholder="np. mycie dwuetapowe, odkurzanie, pranie foteli; zauważona rysa na drzwiach kierowcy"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="vh-products">Użyte produkty i zamontowane elementy</Label>
        <Textarea
          id="vh-products"
          rows={2}
          value={d.products}
          onChange={set('products')}
          placeholder="np. powłoka ceramiczna (nazwa, partia), folia PPF na maskę i błotniki, maty wygłuszające drzwi, kamera cofania"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="vh-price">Cena (грн)</Label>
          <Input id="vh-price" inputMode="decimal" value={d.price} onChange={set('price')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="vh-inv">Nr faktury / rachunku</Label>
          <Input id="vh-inv" value={d.invoice_number} onChange={set('invoice_number')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="vh-warranty">Gwarancja do</Label>
          <Input id="vh-warranty" type="date" value={d.warranty_until} onChange={set('warranty_until')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="vh-next">Następna wizyta / przegląd</Label>
          <Input id="vh-next" type="date" value={d.next_visit_on} onChange={set('next_visit_on')} />
        </div>
      </div>
      {!entry && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(['before', 'after', 'damage', 'document'] as const).map(s => (
            <div key={s} className="space-y-1">
              <Label htmlFor={`vh-f-${s}`}>
                {s === 'document' ? 'Faktura / rachunek (zdjęcie lub PDF)' : `Zdjęcia: ${STAGE_LABEL[s].toLowerCase()}`}
              </Label>
              <Input
                id={`vh-f-${s}`}
                type="file"
                accept={s === 'document' ? 'image/*,application/pdf' : 'image/*'}
                multiple
                onChange={e => setFiles(f => ({ ...f, [s]: Array.from(e.target.files ?? []) }))}
              />
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Button onClick={save} disabled={busy}>
          {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} {entry ? 'Zapisz zmiany' : 'Dodaj wpis'}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Anuluj
        </Button>
      </div>
    </div>
  )
}
