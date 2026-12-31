'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { payDate, payMoney } from '@/components/invoicing/to-pay-card'

interface Candidate {
  id: string
  number: string | null
  seller: string | null
  due_date: string | null
  currency: string
  remaining: number
  overdue: boolean
  can_request: boolean
}

/** „Dodaj faktury”: niezapłacone zakupy, których nie ma jeszcze w „Do zapłacenia”; zaznaczone trafiają na listę. */
export function ToPayAddDialog({
  companyId,
  onClose,
  onAdded,
}: {
  companyId: string
  onClose: () => void
  onAdded: () => void
}) {
  const [items, setItems] = useState<Candidate[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let off = false
    api<{ invoices: Candidate[] }>(`/api/client/purchases-due?company_id=${encodeURIComponent(companyId)}`, {
      cache: 'no-store',
    })
      .then(d => !off && setItems(d.invoices.filter(i => i.can_request)))
      .catch(() => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [companyId])

  const needle = q.trim().toLowerCase()
  const shown = (items ?? []).filter(
    i => !needle || `${i.seller ?? ''} ${i.number ?? ''}`.toLowerCase().includes(needle),
  )

  const save = async () => {
    setSaving(true)
    const left = new Set(picked)
    let error: string | null = null
    for (const id of picked) {
      try {
        await api(`/api/ksef/inbox/${id}`, { method: 'PATCH', body: JSON.stringify({ pay_request: true }) })
        left.delete(id)
      } catch (e) {
        error = (e as Error).message
      }
    }
    setSaving(false)
    if (left.size < picked.size) onAdded()
    if (error) {
      setPicked(left)
      toast.error(`Nie udało się dodać ${left.size} z ${picked.size}: ${error}`)
      return
    }
    toast.success(`Dodano do zapłacenia: ${picked.size}`)
    onClose()
  }

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="flex max-h-[90dvh] max-w-lg flex-col">
        <DialogHeader>
          <DialogTitle>Dodaj faktury do zapłacenia</DialogTitle>
          <DialogDescription>Niezapłacone faktury zakupowe, od najbliższego terminu.</DialogDescription>
        </DialogHeader>
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj: sprzedawca albo numer" />
        <div className="min-h-32 flex-1 overflow-y-auto rounded-md border">
          {failed ? (
            <p className="p-4 text-sm">Nie udało się wczytać faktur. Zamknij okno i spróbuj ponownie.</p>
          ) : !items ? (
            <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" />
          ) : shown.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Nie ma innych niezapłaconych faktur.</p>
          ) : (
            shown.map(i => (
              <label key={i.id} className="flex cursor-pointer items-center gap-3 border-b p-3 last:border-0">
                <Checkbox
                  checked={picked.has(i.id)}
                  onCheckedChange={v =>
                    setPicked(prev => {
                      const next = new Set(prev)
                      if (v) next.add(i.id)
                      else next.delete(i.id)
                      return next
                    })
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{i.seller || 'Sprzedawca'}</span>
                  <span className="block truncate text-xs text-muted-foreground">{i.number}</span>
                </span>
                <span className="shrink-0 text-right text-sm">
                  <span className="block font-semibold">{payMoney(i.remaining, i.currency)}</span>
                  <span
                    className={i.overdue ? 'text-xs text-red-700 dark:text-red-400' : 'text-xs text-muted-foreground'}
                  >
                    {i.due_date ? payDate(i.due_date) : 'bez terminu'}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={saving || !picked.size}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Dodaj{picked.size ? ` (${picked.size})` : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
