'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { newOp, undoOp } from '@/components/activity/undo-op'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/http/client'
import { todayInPoland } from '@/lib/insurance/status'
import type { ResetPlan } from '@/lib/invoicing/unpaid-reset'
import { toastWithUndo } from '@/lib/undo-toast'

type Plan = Omit<ResetPlan, 'ids' | 'upcomingIds'>

interface LastReset {
  op: string
  done: number
  before: string
}
const lastKey = (companyId: string) => `misk-unpaid-reset:${companyId}`
const readLast = (companyId: string): LastReset | null => {
  try {
    return JSON.parse(localStorage.getItem(lastKey(companyId)) ?? 'null') as LastReset | null
  } catch {
    return null
  }
}
const writeLast = (companyId: string, v: LastReset | null) => {
  try {
    if (v) localStorage.setItem(lastKey(companyId), JSON.stringify(v))
    else localStorage.removeItem(lastKey(companyId))
  } catch {}
}

/** „Zacznij od nowa”: wszystkie niezapłacone faktury zakupowe sprzed wybranego dnia oznacza jako zapłacone. */
export function UnpaidResetDialog({
  companyId,
  money,
  onClose,
  onDone,
}: {
  companyId: string
  money: (n: number) => string
  onClose: () => void
  onDone: () => void
}) {
  const [before, setBefore] = useState(() => todayInPoland())
  const [keep, setKeep] = useState(true)
  // Plan pamięta dzień, dla którego go policzono: po zmianie dnia stare liczby od razu znikają
  const [plan, setPlan] = useState<(Plan & { before: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [last, setLast] = useState(() => readLast(companyId))

  useEffect(() => {
    if (!before) return
    let live = true
    api<Plan>(`/api/invoicing/purchases-reset?${new URLSearchParams({ company_id: companyId, before })}`)
      .then(p => {
        if (!live) return
        setError(null)
        setPlan({ ...p, before })
      })
      .catch(e => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [companyId, before])

  const ready = plan?.before === before ? plan : null
  const count = ready ? ready.count + (keep ? 0 : ready.upcomingCount) : 0
  const total = ready ? ready.total + (keep ? 0 : ready.upcomingTotal) : 0

  const undo = async (op: string) => {
    await undoOp(companyId, op)
    writeLast(companyId, null)
    onDone()
  }

  const run = async () => {
    setSaving(true)
    const op = newOp()
    try {
      const r = await api<{ done: number; failed: number }>('/api/invoicing/purchases-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-misk-op': op },
        body: JSON.stringify({ company_id: companyId, before, keep_upcoming: keep }),
      })
      if (r.done) {
        writeLast(companyId, { op, done: r.done, before })
        toastWithUndo(`Oznaczono jako zapłacone: ${r.done}`, () => undo(op), { duration: 60_000 })
      }
      if (r.failed) toast.warning(`Nie udało się oznaczyć: ${r.failed}. Spróbuj jeszcze raz.`)
      onDone()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const undoLast = async () => {
    if (!last) return
    setSaving(true)
    try {
      await undo(last.op)
      toast.success('Cofnięto. Faktury znów mają stan sprzed zmiany.')
      setLast(null)
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Zacznij od nowa z płatnościami</DialogTitle>
          <DialogDescription>
            Wszystkie niezapłacone faktury zakupowe wystawione przed wybranym dniem oznaczymy jako zapłacone, z
            dzisiejszą datą zapłaty. Żadna faktura nie zniknie, a zmianę można cofnąć.
          </DialogDescription>
        </DialogHeader>
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Faktury wystawione przed dniem</span>
          <Input
            type="date"
            value={before}
            max={todayInPoland()}
            onChange={e => setBefore(e.target.value)}
            className="w-44"
          />
        </label>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !ready ? (
          <p className="text-sm text-muted-foreground">{before ? 'Liczę faktury…' : 'Wybierz dzień.'}</p>
        ) : (
          <div className="space-y-3 text-sm">
            {ready.upcomingCount > 0 && (
              <label className="flex items-start gap-2">
                <Checkbox checked={keep} onCheckedChange={v => setKeep(v === true)} className="mt-0.5" />
                <span>
                  Zostaw faktury, których termin płatności jeszcze nie minął w tym dniu: {ready.upcomingCount} (
                  {money(ready.upcomingTotal)})
                </span>
              </label>
            )}
            <p className="rounded-md border bg-muted/40 px-3 py-2">
              Do oznaczenia jako zapłacone: <b>{count}</b>, razem <b>{money(total)}</b>
            </p>
          </div>
        )}
        {last && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
            <span>
              Poprzednio oznaczono: {last.done} (sprzed {last.before})
            </span>
            <Button size="sm" variant="outline" onClick={undoLast} disabled={saving}>
              Cofnij tamtą zmianę
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Anuluj
          </Button>
          <Button onClick={run} disabled={saving || !count}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Oznacz jako zapłacone
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
