'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckSquare, GitBranch, Loader2, Settings } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/lib/context'

interface Item {
  target: 'ksef' | 'sale'
  id: string
  number: string | null
  counterparty: string | null
  gross: number
  currency: string
  issue_date: string | null
  path_name: string
  step_name: string
  step: number
  steps: number
  mine: boolean
}

const href = (i: Item) => (i.target === 'ksef' ? `/ksef/${i.id}` : `/invoices/sales/${i.id}`)
const money = (n: number, c: string) =>
  `${Number(n || 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`

/** Do zatwierdzenia: faktury zakupowe (KSeF) i sprzedażowe czekające na akceptację w ścieżkach akceptacji firmy. */
export default function ApprovalsPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [items, setItems] = useState<Item[] | null>(null)
  const [tab, setTab] = useState<'mine' | 'all'>('mine')

  useEffect(() => {
    if (!cid) return
    let alive = true
    setItems(null)
    fetch(`/api/approvals/mine?company_id=${cid}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { items: [] }))
      .then(j => alive && setItems(j.items ?? []))
      .catch(() => alive && setItems([]))
    return () => {
      alive = false
    }
  }, [cid])

  if (!cid)
    return (
      <p className="p-6 text-sm text-muted-foreground">
        Wybierz firmę u góry, żeby zobaczyć dokumenty do zatwierdzenia.
      </p>
    )

  const mine = (items ?? []).filter(i => i.mine)
  const shown = tab === 'mine' ? mine : (items ?? [])

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <CheckSquare className="h-6 w-6" /> Do zatwierdzenia
          </h1>
          <p className="text-sm text-muted-foreground">
            Faktury zakupowe z KSeF i faktury sprzedaży, które czekają na akceptację w ścieżkach akceptacji firmy{' '}
            {activeCompany?.name}.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/settings/invoices">
            <Settings className="mr-2 h-4 w-4" /> Ścieżki akceptacji
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <Tabs value={tab} onValueChange={v => setTab(v as 'mine' | 'all')}>
            <TabsList>
              <TabsTrigger value="mine">Czekają na mnie ({mine.length})</TabsTrigger>
              <TabsTrigger value="all">Wszystkie w akceptacji ({items?.length ?? 0})</TabsTrigger>
            </TabsList>
          </Tabs>
          <CardDescription className="pt-2">
            Kliknij numer faktury, żeby ją otworzyć i zaakceptować albo odrzucić. Administrator firmy widzi wszystkie
            faktury w akceptacji.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {items === null ? (
            <p className="py-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              Wczytywanie…
            </p>
          ) : shown.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              {tab === 'mine' ? 'Nic nie czeka na Twoją decyzję.' : 'Żadna faktura nie jest w akceptacji.'} Ścieżki
              akceptacji (kto zatwierdza, od jakiej kwoty) ustawisz w{' '}
              <Link href="/settings/invoices" className="underline">
                Ustawienia → Faktury
              </Link>
              .
            </p>
          ) : (
            <ul className="divide-y text-sm">
              {shown.map(i => (
                <li key={`${i.target}:${i.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link href={href(i)} className="font-medium text-primary hover:underline">
                      {i.number ?? 'bez numeru'}
                    </Link>
                    <span className="text-muted-foreground"> · {i.counterparty ?? ''}</span>
                    <div className="text-xs text-muted-foreground">
                      {i.target === 'ksef' ? 'Zakup (KSeF)' : 'Sprzedaż'}
                      {i.issue_date ? ` · ${new Date(i.issue_date).toLocaleDateString(APP_LOCALE)}` : ''} · ścieżka „
                      {i.path_name}”
                    </div>
                  </div>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{money(i.gross, i.currency)}</span>
                    <Badge variant="outline" className="font-normal">
                      <GitBranch className="mr-1 h-3 w-3" />
                      {i.step_name}
                      {i.steps > 1 ? ` ${i.step + 1}/${i.steps}` : ''}
                    </Badge>
                    {!i.mine && <span>(nie Twój etap)</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
