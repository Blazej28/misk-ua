'use client'

import { useEffect, useState } from 'react'
import { Link2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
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
import type { PurchaseGroupPart } from '@/lib/bank/purchase-group'
import { api } from '@/lib/http/client'

interface Group {
  id: string
  booking_date: string
  amount: number
  counterparty_name: string | null
  title: string | null
  parts: PurchaseGroupPart[]
}

/**
 * Zakupy → „Niezapłacone”: płatności Allegro z wyciągu, które sumą równają się kilku niezapłaconym fakturom.
 * Bez dostępu do banku (403) albo bez propozycji nic nie pokazuje.
 */
export function MarketplaceGroups({
  companyId,
  money,
  onDone,
}: {
  companyId: string
  money: (n: number) => string
  onDone: () => void
}) {
  const [data, setData] = useState<{ companyId: string; groups: Group[] } | null>(null)
  const [reload, setReload] = useState(0)
  const [open, setOpen] = useState(false)
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => {
    let live = true
    api<{ groups: Group[] }>(`/api/invoicing/bank/groups?${new URLSearchParams({ company_id: companyId })}`)
      .then(r => live && setData({ companyId, groups: r.groups }))
      .catch(() => live && setData(null))
    return () => {
      live = false
    }
  }, [companyId, reload])

  const groups = data?.companyId === companyId ? data.groups : []
  if (!groups.length) return null
  const chosen = groups.filter(g => !skip.has(g.id))

  const connect = async () => {
    let ok = 0
    let failed = 0
    setProgress({ done: 0, total: chosen.length })
    for (const [i, g] of chosen.entries()) {
      try {
        await api(`/api/invoicing/bank/transactions/${g.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'match',
            parts: g.parts.map(p => ({ source: p.source, id: p.id, amount: p.amount })),
          }),
        })
        ok++
      } catch {
        failed++
      }
      setProgress({ done: i + 1, total: chosen.length })
    }
    setProgress(null)
    if (ok) toast.success(`Połączone płatności: ${ok}. Ich faktury są zapłacone.`)
    if (failed) toast.error(`Nie udało się połączyć: ${failed}. Sprawdź je w „Wyciągi bankowe”.`)
    setOpen(false)
    setReload(n => n + 1)
    onDone()
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:bg-blue-500/10 dark:text-blue-200">
        <span>
          Płatności Allegro z wyciągu, które pasują do kilku faktur naraz: <b>{groups.length}</b> (faktury:{' '}
          {groups.reduce((s, g) => s + g.parts.length, 0)})
        </span>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Link2 className="mr-2 h-4 w-4" /> Sprawdź i połącz
        </Button>
      </div>
      <Dialog open={open} onOpenChange={o => !progress && setOpen(o)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Jedna płatność, kilka faktur</DialogTitle>
            <DialogDescription>
              Suma faktur równa się płatności co do grosza, a wystawiono je w dniach zakupu. Odznacz to, co się nie
              zgadza. Pomyłkę cofniesz w „Wyciągi bankowe” przyciskiem „Cofnij” przy operacji.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] space-y-2 overflow-y-auto">
            {groups.map(g => (
              <label key={g.id} className="flex items-start gap-3 rounded-md border p-3 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={!skip.has(g.id)}
                  onCheckedChange={v =>
                    setSkip(s => {
                      const n = new Set(s)
                      if (v === true) n.delete(g.id)
                      else n.add(g.id)
                      return n
                    })
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {g.booking_date} · {money(g.amount)}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[g.counterparty_name, g.title].filter(Boolean).join(' · ')}
                  </span>
                  {g.parts.map(p => (
                    <span key={p.id} className="mt-1 flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        {p.number ?? '—'} <span className="text-muted-foreground">{p.seller_name}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">{money(p.amount)}</span>
                    </span>
                  ))}
                </span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={!!progress}>
              Zamknij
            </Button>
            <Button onClick={connect} disabled={!!progress || !chosen.length}>
              {progress && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {progress ? `Łączę ${progress.done}/${progress.total}…` : `Połącz zaznaczone (${chosen.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
