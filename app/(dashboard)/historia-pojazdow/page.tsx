'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Loader2, Plus, Search, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { dueState, KIND_LABEL, matchesQuery, normPlate, todayLocal, type EntryKind } from '@/lib/vehicle-history/core'
import {
  carName,
  EntryPhotos,
  fmtDate,
  fmtKm,
  MigrationNotice,
  Page,
  VhHeader,
  type Entry,
  type Photo,
  type Vehicle,
} from '@/components/historia-pojazdow/ui'

interface ListEntry {
  id: string
  vehicle_id: string
  kind: EntryKind
  performed_on: string
  mileage: number | null
  warranty_until: string | null
  next_visit_on: string | null
}
interface ListData {
  vehicles: Vehicle[]
  entries: ListEntry[]
  unassigned: number
}

const EMPTY_FORM = { plate: '', make: '', model: '', customer_name: '', customer_phone: '' }

/** Historia pojazdów – lista aut klientów (numer rejestracyjny = nazwa), wyszukiwarka, terminy, wpisy bez auta. */
export default function VehicleHistoryList() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [data, setData] = useState<ListData | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [loose, setLoose] = useState<{ entries: Entry[]; photos: Photo[] } | null>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      setData(await api<ListData>(`/api/historia-pojazdow/vehicles?company_id=${encodeURIComponent(companyId)}`))
    } catch (e) {
      const d = (e as Error & { data?: { needsMigration?: boolean } }).data
      if (d?.needsMigration) setNeedsMigration(true)
      else toast.error((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])

  const loadLoose = useCallback(async () => {
    if (!companyId) return
    setLoose(
      await api<{ entries: Entry[]; photos: Photo[] }>(
        `/api/historia-pojazdow/unassigned?company_id=${encodeURIComponent(companyId)}`,
      ).catch(() => null),
    )
  }, [companyId])
  useEffect(() => {
    if (data?.unassigned) void loadLoose()
    else setLoose(null)
  }, [data?.unassigned, loadLoose])

  const today = todayLocal()
  const view = useMemo(() => {
    if (!data) return null
    const byVehicle = new Map<string, ListEntry[]>()
    for (const e of data.entries) byVehicle.set(e.vehicle_id, [...(byVehicle.get(e.vehicle_id) ?? []), e])
    const rows = data.vehicles
      .filter(v => !v.archived)
      .map(v => {
        const list = byVehicle.get(v.id) ?? []
        const last = list[0] ?? null
        const km = list.find(e => e.mileage !== null)?.mileage ?? null
        return { v, last, count: list.length, km }
      })
      .filter(r => matchesQuery([r.v.plate, r.v.customer_name, r.v.customer_phone, r.v.make, r.v.model, r.v.vin], q))
      .sort((a, b) => (b.last?.performed_on ?? b.v.created_at).localeCompare(a.last?.performed_on ?? a.v.created_at))
    const plate = new Map(data.vehicles.map(v => [v.id, v.plate]))
    const due = data.entries
      .flatMap(e => [
        ...(dueState(e.next_visit_on, today)
          ? [{ e, date: e.next_visit_on!, what: 'Następna wizyta', state: dueState(e.next_visit_on, today)! }]
          : []),
        ...(dueState(e.warranty_until, today) === 'soon'
          ? [{ e, date: e.warranty_until!, what: 'Koniec gwarancji', state: 'soon' as const }]
          : []),
      ])
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 30)
    return { rows, due, plate }
  }, [data, q, today])

  async function addVehicle() {
    if (!companyId) return
    setBusy(true)
    try {
      const v = await api<Vehicle>('/api/historia-pojazdow/vehicles', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...form }),
      })
      router.push(`/historia-pojazdow/${v.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function assign(entryId: string, plateText: string) {
    if (!companyId || !data) return
    const p = normPlate(plateText)
    if (p.length < 2) return toast.error('Wpisz numer rejestracyjny.')
    try {
      let v = data.vehicles.find(x => x.plate === p)
      if (!v)
        v = await api<Vehicle>('/api/historia-pojazdow/vehicles', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, plate: p }),
        })
      await api(`/api/historia-pojazdow/entries/${entryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ vehicle_id: v.id }),
      })
      toast.success(`Przypisane do ${p}.`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  return (
    <Page>
      <VhHeader
        title="Historia pojazdów"
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Dodaj pojazd
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      {adding && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Nowy pojazd</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ['plate', 'Numer rejestracyjny', 'np. WX12345'],
                  ['make', 'Marka', 'np. BMW'],
                  ['model', 'Model', 'np. X5'],
                  ['customer_name', 'Klient', 'imię i nazwisko albo firma'],
                  ['customer_phone', 'Telefon klienta', ''],
                ] as const
              ).map(([k, label, ph]) => (
                <div key={k} className="space-y-1">
                  <Label htmlFor={`vh-new-${k}`}>{label}</Label>
                  <Input
                    id={`vh-new-${k}`}
                    value={form[k]}
                    placeholder={ph}
                    onChange={e =>
                      setForm(f => ({ ...f, [k]: k === 'plate' ? e.target.value.toUpperCase() : e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Button onClick={addVehicle} disabled={busy || normPlate(form.plate).length < 2}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz pojazd
              </Button>
              <Button variant="ghost" onClick={() => setAdding(false)}>
                Anuluj
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="relative w-full sm:w-[28rem]">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          className="h-10 pl-9 text-base"
          placeholder="Szukaj: numer rejestracyjny, klient, telefon, marka, VIN"
          value={q}
          onChange={e => setQ(e.target.value)}
          autoFocus
        />
      </div>

      {!data ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          {loose && loose.entries.length > 0 && (
            <Card className="border-amber-300">
              <CardHeader>
                <CardTitle className="text-base">Zdjęcia z WhatsAppa bez numeru rejestracyjnego</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {loose.entries.map(e => (
                  <LooseEntry
                    key={e.id}
                    entry={e}
                    photos={loose.photos.filter(p => p.entry_id === e.id)}
                    onAssign={plate => assign(e.id, plate)}
                    onChanged={loadLoose}
                  />
                ))}
              </CardContent>
            </Card>
          )}

          {view && view.due.length > 0 && !q && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4" /> Terminy: następne wizyty i gwarancje
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {view.due.map(d => (
                  <button
                    key={`${d.e.id}-${d.what}`}
                    type="button"
                    className="flex w-full flex-wrap items-center gap-2 rounded px-1 py-1 text-left hover:bg-muted"
                    onClick={() => router.push(`/historia-pojazdow/${d.e.vehicle_id}`)}
                  >
                    <span className="w-24">{fmtDate(d.date)}</span>
                    <span className="font-mono font-medium">{view.plate.get(d.e.vehicle_id)}</span>
                    <span>{d.what}</span>
                    <span className="text-muted-foreground">({KIND_LABEL[d.e.kind]})</span>
                    {d.state === 'overdue' ? (
                      <Badge variant="destructive">po terminie</Badge>
                    ) : (
                      <Badge variant="secondary">wkrótce</Badge>
                    )}
                  </button>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Pojazd</TableHead>
                    <TableHead>Klient</TableHead>
                    <TableHead>Ostatnia usługa</TableHead>
                    <TableHead>Przebieg</TableHead>
                    <TableHead className="text-right">Wpisy</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view?.rows.map(({ v, last, count, km }) => (
                    <TableRow
                      key={v.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/historia-pojazdow/${v.id}`)}
                    >
                      <TableCell className="font-mono font-semibold">{v.plate}</TableCell>
                      <TableCell>{carName(v)}</TableCell>
                      <TableCell>
                        {v.customer_name}
                        <span className="block text-xs text-muted-foreground">{v.customer_phone}</span>
                      </TableCell>
                      <TableCell>
                        {last ? (
                          <>
                            {fmtDate(last.performed_on)}
                            <span className="block text-xs text-muted-foreground">{KIND_LABEL[last.kind]}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">brak wpisów</span>
                        )}
                      </TableCell>
                      <TableCell>{fmtKm(km)}</TableCell>
                      <TableCell className="text-right">{count || ''}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {view && view.rows.length === 0 && (
                <div className="space-y-2 p-6 text-center text-sm text-muted-foreground">
                  {data.vehicles.length ? (
                    <p>Nic nie znaleziono.</p>
                  ) : (
                    <>
                      <ShieldCheck className="mx-auto h-8 w-8" />
                      <p>
                        Dodaj pierwszy pojazd przyciskiem „Dodaj pojazd” albo poproś pracownika, żeby wysłał na
                        WhatsAppie zdjęcie auta z podpisem, np. „WX12345 mycie przed”.
                      </p>
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </Page>
  )
}

function LooseEntry({
  entry,
  photos,
  onAssign,
  onChanged,
}: {
  entry: Entry
  photos: Photo[]
  onAssign: (plate: string) => void
  onChanged: () => void
}) {
  const [plate, setPlate] = useState('')
  return (
    <div className="space-y-2 border-b pb-3 last:border-0">
      <p className="text-sm">
        {fmtDate(entry.performed_on)} · {KIND_LABEL[entry.kind]} · {entry.created_by_name}
        {entry.description ? ` · ${entry.description}` : ''}
      </p>
      <EntryPhotos photos={photos} canEdit onChanged={onChanged} />
      <div className="flex gap-2">
        <Input
          className="w-40"
          placeholder="Numer rejestracyjny"
          value={plate}
          onChange={e => setPlate(e.target.value.toUpperCase())}
          aria-label="Numer rejestracyjny auta"
        />
        <Button size="sm" onClick={() => onAssign(plate)}>
          Przypisz do auta
        </Button>
      </div>
    </div>
  )
}
