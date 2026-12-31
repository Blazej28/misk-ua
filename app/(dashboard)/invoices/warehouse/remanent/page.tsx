'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ClipboardList, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { ListHeader } from '@/components/invoicing/list-layout'
import type { Stocktake } from '@/lib/warehouse/stocktake-core'

const lastDayOfYear = () => {
  const d = new Date()
  // w grudniu i styczniu proponujemy 31 grudnia (remanent na koniec roku), w innych miesiącach dzisiaj
  if (d.getMonth() === 11) return `${d.getFullYear()}-12-31`
  if (d.getMonth() === 0) return `${d.getFullYear() - 1}-12-31`
  return d.toISOString().slice(0, 10)
}

export default function StocktakesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [list, setList] = useState<Stocktake[] | null>(null)
  const [setup, setSetup] = useState<string | null>(null)
  const [date, setDate] = useState(lastDayOfYear())
  const [title, setTitle] = useState('')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await api<{ enabled: boolean; setup?: string; stocktakes: Stocktake[] }>(
        `/api/invoicing/warehouse/stocktakes?company_id=${companyId}`,
      )
      setSetup(r.enabled ? null : (r.setup ?? null))
      setList(r.stocktakes)
    } catch (e) {
      toast.error((e as Error).message)
      setList([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const create = async () => {
    setCreating(true)
    try {
      const r = await api<{ id: string }>('/api/invoicing/warehouse/stocktakes', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, date, title: title || `Remanent ${date.slice(0, 4)}` }),
      })
      router.push(`/invoices/warehouse/remanent/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
      setCreating(false)
    }
  }

  if (!activeCompany) return <div>Wybierz firmę</div>
  const open = list?.find(s => s.status === 'open')

  return (
    <div className="space-y-5">
      <ListHeader
        title="Remanent magazynu"
        subtitle="Spis z natury wszystkich pozycji na wybrany dzień: arkusz do wydruku, wpisanie policzonych ilości, różnice i ich wartość. Zamknięcie remanentu ustawia stany magazynu."
        actions={
          <Button variant="outline" asChild>
            <Link href="/invoices/warehouse">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Magazyn
            </Link>
          </Button>
        }
      />
      {setup && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Remanent: {setup}
        </div>
      )}

      {!setup && !open && (
        <Card>
          <CardContent className="grid gap-3 p-4 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label>Stan na dzień</Label>
              <Input aria-label="Stan na dzień" type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Nazwa</Label>
              <Input
                aria-label="Nazwa"
                placeholder={`Remanent ${date.slice(0, 4)}`}
                value={title}
                onChange={e => setTitle(e.target.value)}
              />
            </div>
            <Button disabled={creating || !date} onClick={create}>
              {creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}{' '}
              Nowy remanent
            </Button>
          </CardContent>
        </Card>
      )}

      {list === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : list.length === 0 ? (
        !setup && <p className="text-sm text-muted-foreground">Nie było jeszcze remanentu.</p>
      ) : (
        <Card>
          <CardContent className="divide-y p-0">
            {list.map(s => (
              <Link
                key={s.id}
                href={`/invoices/warehouse/remanent/${s.id}`}
                className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/50"
              >
                <ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{s.title ?? 'Remanent'}</div>
                  <div className="text-xs text-muted-foreground">
                    stan na {s.stocktake_date} · spisano {s.counted ?? 0} z {s.lines ?? 0} poz.
                  </div>
                </div>
                <span
                  className={
                    s.status === 'open'
                      ? 'text-xs font-medium text-amber-700 dark:text-amber-400'
                      : 'text-xs text-muted-foreground'
                  }
                >
                  {s.status === 'open' ? 'w trakcie' : `zamknięty ${s.closed_at?.slice(0, 10) ?? ''}`}
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
