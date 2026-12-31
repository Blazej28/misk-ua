'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Car, Fuel, Gauge, Loader2, Plus, MessageCircle, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { VehicleFormDialog } from '@/components/vehicles/vehicle-form-dialog'
import { CarSettlementCard } from '@/components/vehicles/car-settlement-card'
import { RefuelDialog } from '@/components/vehicles/refuel-dialog'
import { InspectionBadge, OilBadge } from '@/components/vehicles/status-badges'
import { FUEL_LABEL, type OilStatus, type Vehicle, type VehicleEvent } from '@/lib/vehicles/core'
import { InfoTip } from '@/components/personal/info-tip'

type Row = Vehicle & {
  lastOdometer: number
  averageConsumption: number | null
  lastConsumption: number | null
  costsYear: number
  oil: OilStatus
  inspection: { state: 'ok' | 'soon' | 'overdue' | 'unknown'; daysLeft: number | null }
  drafts: number
}

const money = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const km = (n: number) => n.toLocaleString(APP_LOCALE)

export default function VehiclesPage() {
  const { activeCompany } = useApp()
  const [rows, setRows] = useState<Row[]>([])
  const [unassigned, setUnassigned] = useState<VehicleEvent[]>([])
  const [year, setYear] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [refuelOpen, setRefuelOpen] = useState(false)

  const load = useCallback(async () => {
    if (!activeCompany) return
    setLoading(true)
    try {
      setLoadError(null)
      const res = await fetch(`/api/vehicles?company_id=${activeCompany.id}`)
      const d = await res.json().catch(() => ({}))
      if (res.status === 403) {
        setRows([])
        setUnassigned([])
        setLoadError(d.error || 'Nie masz dostępu do Pojazdów w tej firmie')
        return
      }
      if (!res.ok) throw new Error(d.error || 'Nie udało się pobrać aut')
      setRows(d.vehicles ?? [])
      setUnassigned(d.unassigned ?? [])
      setYear(d.year ?? '')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [activeCompany])
  useEffect(() => {
    load()
  }, [load])

  const assign = async (eventId: string, vehicleId: string) => {
    const res = await fetch(`/api/vehicles/events/${eventId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vehicle_id: vehicleId }),
    })
    if (res.ok) {
      toast.success('Przypisano do auta')
      load()
    } else toast.error((await res.json().catch(() => ({}))).error || 'Nie przypisano')
  }

  if (!activeCompany) return null
  const total = rows.reduce((s, r) => s + r.costsYear, 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Car className="h-6 w-6" /> Pojazdy
            <InfoTip icon="help" label="Co tu widać?">
              Auta firmy: przebieg, spalanie, koszty (paliwo, serwis, opony, polisy), olej i przeglądy.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setAddOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> Dodaj auto
          </Button>
          <Button onClick={() => setRefuelOpen(true)} disabled={rows.length === 0}>
            <Fuel className="mr-2 h-4 w-4" /> Dodaj tankowanie
          </Button>
        </div>
      </div>

      <Alert>
        <MessageCircle className="h-4 w-4" />
        <AlertDescription>
          Tankowanie przez WhatsApp: wyślij na numer firmy zdjęcie licznika i zdjęcie paragonu lub faktury (mogą być
          osobno, w ciągu 30 minut). Dopisz „tankowanie” albo numer rejestracyjny, a odczyt będzie pewniejszy. Odpowiemy
          przebiegiem, litrami, kwotą i spalaniem.
        </AlertDescription>
      </Alert>

      {unassigned.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Tankowania bez auta (
              {unassigned.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {unassigned.map(e => (
              <div
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
              >
                <span>
                  {e.event_date.split('-').reverse().join('.')} ·{' '}
                  {e.odometer !== null ? `${km(e.odometer)} km` : 'bez przebiegu'}
                  {e.liters !== null ? ` · ${e.liters} l` : ''}
                  {e.amount !== null ? ` · ${money(Number(e.amount))} грн` : ''}
                  {e.station ? ` · ${e.station}` : ''}
                </span>
                <Select onValueChange={v => assign(e.id, v)}>
                  <SelectTrigger className="h-8 w-48">
                    <SelectValue placeholder="Przypisz do auta" />
                  </SelectTrigger>
                  <SelectContent>
                    {rows.map(v => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.registration}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {loadError ? (
        <Card>
          <CardContent className="space-y-1 py-10 text-center">
            <p className="font-medium">{loadError}</p>
            <p className="text-sm text-muted-foreground">
              Pojazdy w firmie {activeCompany.name} widzą osoby z dostępem do dokumentów. Dostęp nadaje właściciel w
              „Dostępy firmy”.
            </p>
          </CardContent>
        </Card>
      ) : loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Car className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">Nie ma jeszcze aut</p>
            <p className="max-w-md text-sm text-muted-foreground">
              Dodaj pierwsze auto. Potem przypiszesz do niego tankowania, faktury, paragony i polisy.
            </p>
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Dodaj auto
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Koszty wszystkich aut w {year}: <span className="font-semibold text-foreground">{money(total)} грн</span>{' '}
            brutto
          </p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map(v => (
              <Link key={v.id} href={`/client/vehicles/${v.id}`} className="block">
                <Card className="h-full transition hover:border-primary/50 hover:shadow-sm">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between gap-2 text-lg">
                      <span className="rounded border-2 border-foreground/80 px-2 py-0.5 font-mono tracking-wider">
                        {v.registration}
                      </span>
                      <span className="truncate text-sm font-normal text-muted-foreground">
                        {[v.make, v.model].filter(Boolean).join(' ') || FUEL_LABEL[v.fuel_type]}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-sm">
                      <div>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Gauge className="h-3 w-3" /> Przebieg
                        </div>
                        <div className="font-semibold">{km(v.lastOdometer)} km</div>
                      </div>
                      <div>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Fuel className="h-3 w-3" /> Spalanie
                        </div>
                        <div className="font-semibold">
                          {v.averageConsumption !== null ? `${v.averageConsumption.toLocaleString(APP_LOCALE)} l` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">Koszty {year}</div>
                        <div className="font-semibold">{money(v.costsYear)} грн</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <OilBadge oil={v.oil} />
                      <InspectionBadge
                        due={v.inspection_due_date}
                        state={v.inspection.state}
                        daysLeft={v.inspection.daysLeft}
                      />
                      {v.drafts > 0 && (
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                          {v.drafts} niekompletne
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </>
      )}

      {!loadError && rows.length > 0 && (
        <CarSettlementCard key={activeCompany.id} companyId={activeCompany.id} onChanged={load} />
      )}

      <VehicleFormDialog open={addOpen} onOpenChange={setAddOpen} companyId={activeCompany.id} onSaved={() => load()} />
      <RefuelDialog
        open={refuelOpen}
        onOpenChange={setRefuelOpen}
        companyId={activeCompany.id}
        vehicles={rows}
        onSaved={load}
      />
    </div>
  )
}
