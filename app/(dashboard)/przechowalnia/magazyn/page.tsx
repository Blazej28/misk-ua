'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { locationCode, occupancy } from '@/lib/przechowalnia/core'
import { Field, MigrationNotice, Page, Stat, TiresHeader } from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'

/** Magazyn: miejsca (sektor, regał, półka), zajętość, dodawanie hurtowe. */
export default function WarehousePage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data, needsMigration, reload } = useOverview(companyId)
  const [f, setF] = useState({
    sector: 'A',
    rack_from: '1',
    rack_to: '5',
    shelf_from: '1',
    shelf_to: '4',
    capacity: '1',
  })
  const [busy, setBusy] = useState(false)

  const view = useMemo(() => {
    if (!data) return null
    const occ = occupancy({ locations: data.locations, sets: data.sets })
    const cust = new Map(data.customers.map(c => [c.id, c.name]))
    const setsAt = new Map<string, { id: string; number: string; customer: string }[]>()
    for (const s of data.sets)
      if (s.status === 'stored' && s.location_id)
        setsAt.set(s.location_id, [
          ...(setsAt.get(s.location_id) ?? []),
          { id: s.id, number: s.number, customer: cust.get(s.customer_id) ?? '' },
        ])
    const sectors = new Map<string, typeof data.locations>()
    for (const l of data.locations) sectors.set(l.sector, [...(sectors.get(l.sector) ?? []), l])
    return { occ, setsAt, sectors: [...sectors.entries()] }
  }, [data])

  const add = async () => {
    setBusy(true)
    try {
      const r = await api<{ added: number }>('/api/przechowalnia/locations', {
        method: 'POST',
        body: JSON.stringify({ ...f, company_id: companyId }),
      })
      toast.success(T.warehouse.added(r.added))
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const patch = async (id: string, body: Record<string, unknown>) => {
    await api(`/api/przechowalnia/locations/${id}`, { method: 'PATCH', body: JSON.stringify(body) }).catch(e =>
      toast.error((e as Error).message),
    )
    reload()
  }
  const remove = async (id: string) => {
    if (!window.confirm(T.confirmDelete)) return
    await api(`/api/przechowalnia/locations/${id}`, { method: 'DELETE' }).catch(e => toast.error((e as Error).message))
    reload()
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <TiresHeader title={T.warehouse.title} subtitle={T.warehouse.subtitle} />
      <MigrationNotice show={needsMigration} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{T.warehouse.addBulk}</CardTitle>
        </CardHeader>
        <CardContent className="grid items-end gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <Field label={T.warehouse.sector}>
            <Input value={f.sector} onChange={e => setF(p => ({ ...p, sector: e.target.value.toUpperCase() }))} />
          </Field>
          <Field label={T.warehouse.racks}>
            <div className="flex gap-1">
              <Input
                inputMode="numeric"
                value={f.rack_from}
                onChange={e => setF(p => ({ ...p, rack_from: e.target.value }))}
              />
              <Input
                inputMode="numeric"
                value={f.rack_to}
                onChange={e => setF(p => ({ ...p, rack_to: e.target.value }))}
              />
            </div>
          </Field>
          <Field label={T.warehouse.shelves}>
            <div className="flex gap-1">
              <Input
                inputMode="numeric"
                value={f.shelf_from}
                onChange={e => setF(p => ({ ...p, shelf_from: e.target.value }))}
              />
              <Input
                inputMode="numeric"
                value={f.shelf_to}
                onChange={e => setF(p => ({ ...p, shelf_to: e.target.value }))}
              />
            </div>
          </Field>
          <Field label={T.warehouse.capacity}>
            <Input
              inputMode="numeric"
              value={f.capacity}
              onChange={e => setF(p => ({ ...p, capacity: e.target.value }))}
            />
          </Field>
          <Button onClick={add} disabled={busy || !f.sector}>
            {T.add}
          </Button>
        </CardContent>
      </Card>

      {!data || !view ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label={T.warehouse.total} value={String(view.occ.capacity)} />
            <Stat label={T.warehouse.used} value={String(view.occ.occupied)} />
            <Stat label={T.warehouse.free} value={String(view.occ.free)} />
            <Stat label={T.sets.noPlace} value={String(view.occ.withoutPlace)} danger={view.occ.withoutPlace > 0} />
          </div>
          {data.locations.length === 0 && <p className="text-sm text-muted-foreground">{T.warehouse.empty}</p>}
          {view.sectors.map(([sector, locs]) => (
            <Card key={sector}>
              <CardHeader>
                <CardTitle className="text-base">
                  {T.warehouse.sector} {sector}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {locs.map(l => {
                  const here = view.setsAt.get(l.id) ?? []
                  const full = here.length >= Math.max(1, l.capacity)
                  return (
                    <div
                      key={l.id}
                      className={`space-y-1 rounded-md border p-2 text-xs ${!l.active ? 'opacity-50' : full ? 'border-red-300 bg-red-50 dark:bg-red-500/10' : here.length ? 'border-amber-300 bg-amber-50 dark:bg-amber-500/10' : 'border-emerald-300 bg-emerald-50 dark:bg-emerald-500/10'}`}
                    >
                      <div className="flex items-center gap-1">
                        <span className="font-mono text-sm font-semibold">{locationCode(l)}</span>
                        <span className="ml-auto">
                          {here.length}/{l.capacity}
                        </span>
                      </div>
                      {here.map(s => (
                        <Link key={s.id} href={`/przechowalnia/komplety/${s.id}`} className="block truncate underline">
                          {s.number} {s.customer}
                        </Link>
                      ))}
                      <div className="flex gap-1 pt-1">
                        <button type="button" className="underline" onClick={() => patch(l.id, { active: !l.active })}>
                          {l.active ? T.warehouse.deactivate : T.warehouse.activate}
                        </button>
                        <input
                          className="w-10 rounded border bg-background px-1"
                          defaultValue={l.capacity}
                          inputMode="numeric"
                          title={T.warehouse.capacity}
                          onBlur={e =>
                            Number(e.target.value) !== l.capacity && patch(l.id, { capacity: e.target.value })
                          }
                        />
                        {!here.length && (
                          <button
                            type="button"
                            className="ml-auto text-red-600"
                            onClick={() => remove(l.id)}
                            aria-label={T.delete}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </Page>
  )
}
