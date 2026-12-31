'use client'

import { APP_LOCALE } from '@/lib/country'
import { SETTINGS_V2 } from '@/components/nav/settings-version'
import { useEffect, useMemo, useState } from 'react'
import { History, Loader2, Search } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { HistoryExportButton } from '@/components/audit/history-export-dialog'
import { useApp } from '@/lib/context'
import type { HistoryEvent } from '@/lib/audit/history'

const fmt = (d: string) =>
  d.length > 10
    ? new Date(d).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })
    : new Date(d).toLocaleDateString(APP_LOCALE)
const kindOf = (a: string) => (a.startsWith('Zaksięgowana') ? 'Zaksięgowana' : a.split(':')[0])
const money = (n: number, c: string) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`

/** Historia działań: kto i kiedy dodał, sprawdził, zaksięgował, wystawił, wysłał do KSeF i oznaczył jako zapłaconą fakturę. */
export default function ActivityPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const today = new Date().toLocaleDateString('sv-SE')
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const [events, setEvents] = useState<HistoryEvent[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState('all')
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!cid || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return
    let alive = true
    setEvents(null)
    setError(null)
    fetch(`/api/audit/history?company_id=${cid}&from=${from}&to=${to}&format=json`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!alive) return
        if (!r.ok) throw new Error(j.error || 'Nie udało się wczytać historii')
        setEvents(j.events ?? [])
        setTotal(j.total ?? 0)
      })
      .catch(e => alive && (setError((e as Error).message), setEvents([])))
    return () => {
      alive = false
    }
  }, [cid, from, to])

  const actions = useMemo(() => [...new Set((events ?? []).map(e => kindOf(e.action)))].sort(), [events])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (events ?? []).filter(
      e =>
        (kind === 'all' || e.action.startsWith(kind)) &&
        (!t ||
          [e.action, e.who, e.doc_number, e.counterparty, e.ksef_number ?? ''].some(v => v.toLowerCase().includes(t))),
    )
  }, [events, kind, q])

  if (!cid)
    return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę u góry, żeby zobaczyć historię działań.</p>

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <History className="h-6 w-6" /> {SETTINGS_V2 ? 'Historia faktur' : 'Historia działań'}
          </h1>
          <p className="text-sm text-muted-foreground">
            Kto i kiedy dodał, sprawdził, zaksięgował, wystawił, wysłał do KSeF i oznaczył jako zapłaconą fakturę firmy{' '}
            {activeCompany?.name}.
          </p>
        </div>
        <HistoryExportButton companyId={cid} />
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Zdarzenia faktur z okresu</CardTitle>
          <CardDescription>
            Okres dotyczy daty wystawienia faktury. Plik CSV do kontroli pobierzesz przyciskiem „Historia do kontroli”.
          </CardDescription>
          <div className="flex flex-wrap items-end gap-3 pt-2">
            <div>
              <Label className="text-xs">Od</Label>
              <Input
                aria-label="Od"
                type="date"
                value={from}
                onChange={e => setFrom(e.target.value)}
                className="w-40"
              />
            </div>
            <div>
              <Label className="text-xs">Do</Label>
              <Input aria-label="Do" type="date" value={to} onChange={e => setTo(e.target.value)} className="w-40" />
            </div>
            <div>
              <Label className="text-xs">Typ działania</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger aria-label="Typ działania" className="w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Wszystkie</SelectItem>
                  {actions.map(a => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="relative min-w-52 flex-1">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input placeholder="Szukaj w historii…" value={q} onChange={e => setQ(e.target.value)} className="pl-8" />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {events === null ? (
            <p className="py-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              Wczytywanie…
            </p>
          ) : error ? (
            <p className="py-6 text-sm text-destructive">{error}</p>
          ) : shown.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">Brak zdarzeń w tym okresie.</p>
          ) : (
            <>
              <ul className="divide-y text-sm">
                {shown.slice(0, 500).map((e, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <span className="font-medium">{e.action}</span>
                      {e.who && <span className="text-muted-foreground"> · {e.who}</span>}
                      <div className="text-xs text-muted-foreground">
                        <Badge variant="outline" className="mr-1 font-normal">
                          {e.doc_kind}
                        </Badge>
                        {e.doc_number} · {e.counterparty} · {money(e.gross, e.currency)}
                      </div>
                    </div>
                    <span className="text-xs text-muted-foreground">{fmt(e.date)}</span>
                  </li>
                ))}
              </ul>
              {(shown.length > 500 || total > (events?.length ?? 0)) && (
                <p className="pt-2 text-xs text-muted-foreground">
                  Pokazujemy najnowsze zdarzenia. Pełną listę pobierzesz w pliku „Historia do kontroli”.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
