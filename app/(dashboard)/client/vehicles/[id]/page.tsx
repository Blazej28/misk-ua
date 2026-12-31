'use client'

import { APP_LOCALE } from '@/lib/country'
import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Archive,
  ArrowLeft,
  FileText,
  Fuel,
  Gauge,
  Image as ImageIcon,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Shield,
  Trash2,
  Unlink,
  Wrench,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/lib/context'
import { VehicleFormDialog } from '@/components/vehicles/vehicle-form-dialog'
import { RefuelDialog } from '@/components/vehicles/refuel-dialog'
import { VehicleEventDialog } from '@/components/vehicles/event-dialog'
import { InspectionBadge, OilBadge } from '@/components/vehicles/status-badges'
import { vehicleVatSummary } from '@/lib/vehicles/vat'
import { MileageTab } from '@/components/vehicles/mileage-tab'
import { AttachDocumentDialog } from '@/components/vehicles/attach-document-dialog'
import { LeaseList, type LeaseView } from '@/components/leases/lease-list'
import { EquipmentInspectionsCard } from '@/components/equipment/equipment-inspections'
import { ET as EQUIPMENT_T } from '@/lib/equipment/texts'
import {
  EVENT_LABEL,
  FUEL_LABEL,
  type ConsumptionPoint,
  type OilStatus,
  type Vehicle,
  type VehicleEvent,
} from '@/lib/vehicles/core'
import { COST_GROUP_LABEL, type CostGroup, type CostLine } from '@/lib/vehicles/costs'
import { todayInCountry } from '@/lib/today'

interface Detail {
  vehicle: Vehicle & { lastOdometer: number }
  events: VehicleEvent[]
  consumption: { points: ConsumptionPoint[]; average: number | null; distance: number; liters: number }
  oil: OilStatus
  inspection: { state: 'ok' | 'soon' | 'overdue' | 'unknown'; daysLeft: number | null }
  costs: { lines: CostLine[]; totals: Record<CostGroup, number>; total: number }
  policies: {
    id: string
    policy_number: string
    insurer_name: string | null
    start_date: string
    end_date: string
    premium_amount: number | null
    document_url: string | null
    document_name: string | null
    payment_confirmation_url: string | null
    payment_confirmation_name: string | null
  }[]
  documents: {
    id: string
    file_name: string | null
    original_file_name: string | null
    counterparty: string | null
    amount: number | null
    doc_date: string | null
    created_at: string
    file_url: string | null
  }[]
  invoices: {
    id: string
    invoice_number: string | null
    seller_name: string | null
    gross_amount: number | null
    issue_date: string | null
  }[]
  leases?: LeaseView[]
  year: string
}

const money = (n: number | string | null) =>
  n === null ? '—' : Number(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const km = (n: number | null) => (n === null ? '—' : n.toLocaleString(APP_LOCALE))
const pl = (iso: string) => iso.split('-').reverse().join('.')
const SOURCE_LABEL = { manual: 'ręcznie', upload: 'aplikacja', whatsapp: 'WhatsApp' } as const

export default function VehicleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  const [d, setD] = useState<Detail | null>(null)
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [editOpen, setEditOpen] = useState(false)
  const [refuelOpen, setRefuelOpen] = useState(false)
  const [eventOpen, setEventOpen] = useState(false)
  const [editEvent, setEditEvent] = useState<VehicleEvent | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  const [tab, setTab] = useState('history')
  // Powrót z wydruku ewidencji (#kilometrowka) otwiera zakładkę Kilometrówka
  useEffect(() => {
    if (window.location.hash === '#kilometrowka') setTab('mileage')
    if (window.location.hash === '#badania') setTab('inspections')
  }, [])
  const [mileageKey, setMileageKey] = useState(0)

  const router = useRouter()
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/vehicles/${id}?year=${year}`)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      // Bez komunikatu w rogu: błąd pokazujemy na stronie (zamiast kręcącego się kółka)
      setLoadError(
        res.status === 403 || res.status === 404
          ? 'Tego auta nie ma w wybranej firmie albo nie masz dostępu do Pojazdów w tej firmie.'
          : j.error || 'Nie udało się pobrać auta',
      )
      return
    }
    setLoadError(null)
    setD(j)
  }, [id, year])
  useEffect(() => {
    load()
  }, [load])
  // Zmiana firmy w nagłówku: auto innej firmy → wracamy do listy aut wybranej firmy
  useEffect(() => {
    if (d && activeCompany && d.vehicle.company_id !== activeCompany.id) router.replace('/client/vehicles')
  }, [d, activeCompany, router])

  const removeEvent = async (e: VehicleEvent) => {
    if (
      !window.confirm(
        `Usunąć wpis „${EVENT_LABEL[e.kind]}” z ${pl(e.event_date)}? Paragon w „Moje dokumenty” i faktura zostają.`,
      )
    )
      return
    const res = await fetch(`/api/vehicles/events/${e.id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Usunięto wpis')
      load()
    } else toast.error('Nie usunięto wpisu')
  }
  const detach = async (param: 'document_id' | 'ksef_invoice_id', docId: string) => {
    const res = await fetch(`/api/vehicles/${id}/documents?${param}=${docId}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Odpięto od auta (dokument zostaje w systemie)')
      load()
    } else toast.error('Nie odpięto')
  }
  const archive = async () => {
    if (!d) return
    const next = !d.vehicle.archived_at
    if (
      next &&
      !window.confirm('Przenieść auto do archiwum? Historia i koszty zostają, auto zniknie z listy i z przypomnień.')
    )
      return
    const res = await fetch(`/api/vehicles/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived: next }),
    })
    if (res.ok) {
      toast.success(next ? 'Auto w archiwum' : 'Przywrócono auto')
      load()
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card>
          <CardContent className="space-y-3 p-6">
            <p className="font-semibold">Nie można otworzyć auta</p>
            <p className="text-sm text-muted-foreground">{loadError}</p>
            <Button size="sm" asChild>
              <Link href="/client/vehicles">
                <ArrowLeft className="mr-2 h-4 w-4" /> Lista aut
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }
  if (!d || !activeCompany) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }
  const v = d.vehicle
  const perEvent = new Map(d.consumption.points.map(p => [p.eventId, p.per100]))
  const years = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i))

  return (
    <div className="space-y-6">
      <Button variant="ghost" className="-ml-2" asChild>
        <Link href="/client/vehicles">
          <ArrowLeft className="mr-2 h-4 w-4" /> Pojazdy
        </Link>
      </Button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold">
            <span className="rounded border-2 border-foreground/80 px-2 font-mono tracking-wider">
              {v.registration}
            </span>
            <span>{[v.make, v.model].filter(Boolean).join(' ')}</span>
            {v.archived_at && <Badge variant="secondary">Archiwum</Badge>}
          </h1>
          <p className="text-sm">
            <Badge
              variant="outline"
              className="border-sky-400 text-sky-700 dark:text-sky-300"
              title="Tak program księguje paliwo i koszty tego auta (zmiana: Edytuj → Rodzaj auta do VAT)"
            >
              Rozliczenie: {vehicleVatSummary(v)}
            </Badge>
          </p>
          <p className="text-sm text-muted-foreground">
            {[
              FUEL_LABEL[v.fuel_type],
              v.production_year,
              v.vin ? `VIN ${v.vin}` : null,
              v.driver_name ? `kierowca: ${v.driver_name}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="mr-2 h-4 w-4" /> Edytuj
          </Button>
          <Button variant="outline" size="sm" onClick={archive}>
            <Archive className="mr-2 h-4 w-4" /> {v.archived_at ? 'Przywróć' : 'Archiwizuj'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditEvent(null)
              setEventOpen(true)
            }}
          >
            <Wrench className="mr-2 h-4 w-4" /> Dodaj wpis
          </Button>
          <Button size="sm" onClick={() => setRefuelOpen(true)}>
            <Fuel className="mr-2 h-4 w-4" /> Dodaj tankowanie
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Gauge className="h-3.5 w-3.5" /> Przebieg
            </div>
            <div className="text-2xl font-bold">{km(v.lastOdometer)} km</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Fuel className="h-3.5 w-3.5" /> Średnie spalanie
            </div>
            <div className="text-2xl font-bold">
              {d.consumption.average !== null ? `${d.consumption.average.toLocaleString(APP_LOCALE)} l/100 km` : '—'}
            </div>
            <div className="text-xs text-muted-foreground">
              {d.consumption.distance > 0 ? `z ${km(d.consumption.distance)} km` : 'potrzebne 2 tankowania do pełna'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <div className="text-xs text-muted-foreground">Koszty {d.year === 'all' ? 'łącznie' : d.year} (brutto)</div>
            <div className="text-2xl font-bold">{money(d.costs.total)} грн</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1.5 pt-5">
            <OilBadge oil={d.oil} />
            <InspectionBadge due={v.inspection_due_date} state={d.inspection.state} daysLeft={d.inspection.daysLeft} />
          </CardContent>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="history">Historia</TabsTrigger>
          <TabsTrigger value="mileage">Kilometrówka</TabsTrigger>
          <TabsTrigger value="docs">
            Dokumenty (
            {d.documents.length +
              d.invoices.length +
              d.events.filter(e => e.receipt_url && !e.document_id && !e.ksef_invoice_id).length}
            )
          </TabsTrigger>
          <TabsTrigger value="policies">Polisy ({d.policies.length})</TabsTrigger>
          <TabsTrigger value="leasing">Leasing{d.leases?.length ? ` (${d.leases.length})` : ''}</TabsTrigger>
          <TabsTrigger value="costs">Koszty</TabsTrigger>
          <TabsTrigger value="inspections">{EQUIPMENT_T.cardTitle}</TabsTrigger>
        </TabsList>

        <TabsContent value="inspections">
          <EquipmentInspectionsCard
            companyId={activeCompany.id}
            subject={{
              kind: 'vehicle',
              id: v.id,
              name: [v.registration, v.make, v.model].filter(Boolean).join(' '),
            }}
          />
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Rodzaj</TableHead>
                    <TableHead className="text-right">Przebieg</TableHead>
                    <TableHead className="text-right">Litry</TableHead>
                    <TableHead className="text-right">Kwota</TableHead>
                    <TableHead className="text-right">l/100 km</TableHead>
                    <TableHead>Stacja / opis</TableHead>
                    <TableHead>Pliki</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.events.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                        Brak wpisów. Dodaj tankowanie albo wymianę oleju.
                      </TableCell>
                    </TableRow>
                  )}
                  {d.events.map(e => (
                    <TableRow key={e.id} className={e.status === 'draft' ? 'bg-amber-50 dark:bg-amber-950/30' : ''}>
                      <TableCell className="whitespace-nowrap">{pl(e.event_date)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {EVENT_LABEL[e.kind]}
                        {e.kind === 'fuel' && !e.full_tank && (
                          <span className="text-xs text-muted-foreground"> (częściowe)</span>
                        )}
                        {e.status === 'draft' && (
                          <Badge variant="secondary" className="ml-1">
                            niekompletne
                          </Badge>
                        )}
                        <div className="text-xs text-muted-foreground">{SOURCE_LABEL[e.source]}</div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">{km(e.odometer)}</TableCell>
                      <TableCell className="text-right">{e.liters ?? '—'}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{money(e.amount)}</TableCell>
                      <TableCell className="text-right">
                        {perEvent.get(e.id)?.toLocaleString(APP_LOCALE) ?? '—'}
                      </TableCell>
                      <TableCell className="max-w-[16rem]">
                        <div className="truncate">{e.station ?? e.notes ?? ''}</div>
                        {e.ai_note && (
                          <div className="truncate text-xs text-amber-700 dark:text-amber-300">{e.ai_note}</div>
                        )}
                        {e.ksef_invoice_id && (
                          <Link href={`/ksef/${e.ksef_invoice_id}`} className="text-xs text-primary hover:underline">
                            faktura z KSeF
                          </Link>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {e.odometer_photo_url && (
                          <a
                            href={e.odometer_photo_url}
                            target="_blank"
                            rel="noreferrer"
                            title="Zdjęcie licznika"
                            className="mr-2 inline-flex text-primary"
                          >
                            <ImageIcon className="h-4 w-4" />
                          </a>
                        )}
                        {e.receipt_url && (
                          <a
                            href={e.receipt_url}
                            target="_blank"
                            rel="noreferrer"
                            title="Paragon / faktura"
                            className="inline-flex text-primary"
                          >
                            <Receipt className="h-4 w-4" />
                          </a>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => {
                            setEditEvent(e)
                            setEventOpen(true)
                          }}
                          aria-label="Popraw"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => removeEvent(e)}
                          aria-label="Usuń"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mileage">
          <MileageTab key={mileageKey} vehicleId={v.id} onEditVehicle={() => setEditOpen(true)} />
        </TabsContent>

        <TabsContent value="costs" className="space-y-4">
          <div className="flex items-center gap-2">
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map(y => (
                  <SelectItem key={y} value={y}>
                    {y}
                  </SelectItem>
                ))}
                <SelectItem value="all">Cały okres</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-sm text-muted-foreground">
              Fakturę z KSeF przypiszesz do auta na karcie faktury, polisę w „Moje polisy”.
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(Object.keys(COST_GROUP_LABEL) as CostGroup[]).map(g => (
              <Card key={g}>
                <CardContent className="pt-5">
                  <div className="text-xs text-muted-foreground">{COST_GROUP_LABEL[g]}</div>
                  <div className="text-lg font-semibold">{money(d.costs.totals[g])} грн</div>
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Grupa</TableHead>
                    <TableHead>Opis</TableHead>
                    <TableHead className="text-right">Kwota brutto</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.costs.lines.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                        Brak kosztów w tym okresie.
                      </TableCell>
                    </TableRow>
                  )}
                  {d.costs.lines.map(l => (
                    <TableRow key={`${l.source}-${l.id}`}>
                      <TableCell className="whitespace-nowrap">{l.date ? pl(l.date) : '—'}</TableCell>
                      <TableCell className="whitespace-nowrap">{COST_GROUP_LABEL[l.group]}</TableCell>
                      <TableCell>
                        {l.href ? (
                          <Link href={l.href} className="text-primary hover:underline">
                            {l.title || 'Otwórz'}
                          </Link>
                        ) : (
                          l.title
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {money(l.amount)} {l.currency === 'UAH' ? 'грн' : l.currency}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="leasing">
          <LeaseList
            companyId={activeCompany.id}
            vehicle={{ id: v.id, fuelType: v.fuel_type }}
            leases={d.leases ?? []}
            year={d.year}
            onChanged={load}
          />
        </TabsContent>

        <TabsContent value="policies">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4" /> Polisy auta
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {d.policies.length === 0 && (
                <p className="text-muted-foreground">
                  Brak polis. Polisa z numerem rejestracyjnym auta przypisze się sama; możesz też wybrać auto w „Moje
                  polisy”.
                </p>
              )}
              {d.policies.map(p => {
                const active = p.end_date >= todayInCountry()
                return (
                  <div key={p.id} className="space-y-1 rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {p.policy_number} · {p.insurer_name}
                      </span>
                      <Badge variant={active ? 'default' : 'secondary'}>{active ? 'aktywna' : 'wygasła'}</Badge>
                    </div>
                    <div className="text-muted-foreground">
                      {pl(p.start_date)}–{pl(p.end_date)} · składka {money(p.premium_amount)} грн
                    </div>
                    <div className="flex flex-wrap gap-3 pt-1">
                      {p.document_url ? (
                        <a
                          href={p.document_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <FileText className="h-3.5 w-3.5" /> Polisa{p.document_name ? ` (${p.document_name})` : ''}
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">Brak pliku polisy</span>
                      )}
                      {p.payment_confirmation_url && (
                        <a
                          href={p.payment_confirmation_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <Receipt className="h-3.5 w-3.5" /> Potwierdzenie płatności
                        </a>
                      )}
                      <Link href="/client/insurance" className="text-xs text-primary hover:underline">
                        Otwórz w „Moje polisy”
                      </Link>
                    </div>
                  </div>
                )
              })}
              <Button variant="link" asChild className="h-auto p-0">
                <Link href="/client/insurance">
                  <Plus className="mr-1 h-3 w-3" /> Moje polisy
                </Link>
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="docs" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              Faktury za serwis, opony i paliwo, protokoły przeglądów i inne pliki auta. Dokumenty są też w „Moje
              dokumenty”.
            </p>
            <Button size="sm" onClick={() => setAttachOpen(true)}>
              <Link2 className="mr-2 h-4 w-4" /> Podepnij dokument
            </Button>
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Dokument</TableHead>
                    <TableHead>Źródło</TableHead>
                    <TableHead className="text-right">Kwota</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.documents.length + d.invoices.length === 0 && !d.events.some(e => e.receipt_url) && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                        Brak dokumentów. Podepnij fakturę z KSeF, plik z „Moje dokumenty” albo dodaj nowy plik.
                      </TableCell>
                    </TableRow>
                  )}
                  {d.invoices.map(r => (
                    <TableRow key={`k-${r.id}`}>
                      <TableCell className="whitespace-nowrap">{r.issue_date ? pl(r.issue_date) : '—'}</TableCell>
                      <TableCell>
                        <Link
                          href={`/ksef/${r.id}`}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <Receipt className="h-3.5 w-3.5" /> {r.seller_name} {r.invoice_number}
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">Faktura KSeF</TableCell>
                      <TableCell className="whitespace-nowrap text-right">{money(r.gross_amount)} грн</TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Odepnij od auta"
                          onClick={() => detach('ksef_invoice_id', r.id)}
                        >
                          <Unlink className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {d.documents.map(r => (
                    <TableRow key={`d-${r.id}`}>
                      <TableCell className="whitespace-nowrap">
                        {pl((r.doc_date ?? r.created_at).slice(0, 10))}
                      </TableCell>
                      <TableCell>
                        {r.file_url ? (
                          <a
                            href={r.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <FileText className="h-3.5 w-3.5" /> {r.file_name ?? r.original_file_name}
                          </a>
                        ) : (
                          (r.file_name ?? r.original_file_name)
                        )}
                        {r.counterparty && <div className="text-xs text-muted-foreground">{r.counterparty}</div>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">Moje dokumenty</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {r.amount !== null ? `${money(r.amount)} грн` : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Odepnij od auta"
                          onClick={() => detach('document_id', r.id)}
                        >
                          <Unlink className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {d.events
                    .filter(e => (e.receipt_url && !e.document_id && !e.ksef_invoice_id) || e.odometer_photo_url)
                    .map(e => (
                      <TableRow key={`e-${e.id}`}>
                        <TableCell className="whitespace-nowrap">{pl(e.event_date)}</TableCell>
                        <TableCell className="space-x-3">
                          {e.receipt_url && !e.document_id && !e.ksef_invoice_id && (
                            <a
                              href={e.receipt_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              <Receipt className="h-3.5 w-3.5" /> {e.receipt_name ?? 'Paragon / faktura'}
                            </a>
                          )}
                          {e.odometer_photo_url && (
                            <a
                              href={e.odometer_photo_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              <ImageIcon className="h-3.5 w-3.5" /> Zdjęcie licznika
                            </a>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">Wpis: {EVENT_LABEL[e.kind]}</TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          {e.amount !== null ? `${money(e.amount)} грн` : '—'}
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <VehicleFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        companyId={activeCompany.id}
        vehicle={v}
        onSaved={() => {
          load()
          setMileageKey(k => k + 1)
        }}
      />
      <RefuelDialog
        open={refuelOpen}
        onOpenChange={setRefuelOpen}
        companyId={activeCompany.id}
        vehicles={[v]}
        vehicleId={v.id}
        onSaved={load}
      />
      <AttachDocumentDialog open={attachOpen} onOpenChange={setAttachOpen} vehicleId={v.id} onSaved={load} />
      <VehicleEventDialog
        open={eventOpen}
        onOpenChange={setEventOpen}
        vehicleId={v.id}
        event={editEvent}
        onSaved={load}
      />
    </div>
  )
}
