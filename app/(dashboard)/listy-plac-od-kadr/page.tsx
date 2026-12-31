'use client'

import { useEffect, useState } from 'react'
import { BookCheck, Building2, ChevronDown, ChevronRight, Download, Loader2, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useApp } from '@/lib/context'
import { APP_LOCALE } from '@/lib/country'
import { payrollViewCsv, type PayrollViewEntry, type PayrollViewTotals } from '@/lib/hr/payroll-view'

interface ListView {
  id: string
  name: string
  period_start: string
  period_end: string
  payment_date: string | null
  status: string
  status_label: string
  bookable: boolean
  entries: PayrollViewEntry[]
  totals: PayrollViewTotals
}

const money = (n: number) =>
  n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' грн'
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString(APP_LOCALE) : '—')

/**
 * „Listy płac od kadr” – biuro rachunkowe widzi gotowe listy płac przygotowane przez kadrową (także z innego biura)
 * i księguje z nich wynagrodzenia, ZUS i PIT-4. Tylko odczyt; zmiany robi osoba prowadząca kadry.
 */
export default function PayrollFromHrPage() {
  const { activeCompany } = useApp()
  const [lists, setLists] = useState<ListView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [canBook, setCanBook] = useState(false)
  const [booking, setBooking] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!activeCompany) return
    let alive = true
    setError(null)
    fetch(`/api/hr/payroll-view?companyId=${encodeURIComponent(activeCompany.id)}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Nie udało się wczytać list płac')
        if (!alive) return
        setLists(j.lists ?? [])
        setCanBook(!!j.canBook)
      })
      .catch(e => alive && setError(e instanceof Error ? e.message : 'Błąd'))
    return () => {
      alive = false
    }
  }, [activeCompany, reload])

  // „Zaksięguj” jednym kliknięciem: pełna księgowość – dowód PLA w buforze dziennika; KPiR – lista jest już w księdze
  const book = async (l: ListView) => {
    if (!activeCompany) return
    setBooking(l.id)
    try {
      const r = await fetch('/api/ksiegowosc/listy-plac', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: activeCompany.id, listId: l.id }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zaksięgować')
      toast.success(`Zaksięgowano: ${l.name}`, {
        description:
          j.change === 'reversed'
            ? 'Kwoty listy zmieniły się od poprzedniego księgowania. W buforze dziennika czekają storno starego dowodu i nowy dowód PLA. Zatwierdź oba.'
            : j.fullBooks
              ? 'Dowód PLA czeka w buforze dziennika (Księgowość → „Pełna księgowość: plan kont, dziennik”). Zatwierdź go jak inne dowody.'
              : 'Wynagrodzenia i składki pracodawcy są w KPiR w kolumnie wynagrodzeń.',
        duration: 10000,
      })
      setReload(x => x + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zaksięgować')
    } finally {
      setBooking(null)
    }
  }

  const download = (l: ListView) => {
    const blob = new Blob([payrollViewCsv(l.name, l.entries)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `lista-plac-${l.period_start.slice(0, 7)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (!activeCompany) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Wybierz firmę</h1>
      </div>
    )
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <Receipt className="h-5 w-5 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight">Listy płac od kadr</h1>
        </div>
        <p className="text-muted-foreground">
          Gotowe listy płac firmy {activeCompany.name} od osoby prowadzącej kadry – kwoty do zaksięgowania wynagrodzeń
          oraz do zapłaty ZUS i PIT-4. Listy zmienia kadrowa; Ty klikasz „Zaksięguj”.
        </p>
      </div>

      {error && (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">{error}</CardContent>
        </Card>
      )}
      {!error && !lists && (
        <div className="flex items-center gap-2 p-6 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" /> Ładowanie list płac…
        </div>
      )}
      {lists && lists.length === 0 && (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Kadry nie przygotowały jeszcze żadnej listy płac (wersje robocze nie są tu pokazywane).
          </CardContent>
        </Card>
      )}

      {lists?.map(l => {
        const isOpen = open === l.id
        return (
          <Card key={l.id}>
            <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                  {l.name} <Badge variant="outline">{l.status_label}</Badge>
                </CardTitle>
                <CardDescription>
                  Okres {date(l.period_start)} – {date(l.period_end)} · wypłata {date(l.payment_date)} ·{' '}
                  {l.entries.length} os.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                {canBook && l.bookable && (
                  <Button size="sm" disabled={booking === l.id} onClick={() => book(l)}>
                    {booking === l.id ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <BookCheck className="mr-2 h-4 w-4" />
                    )}
                    Zaksięguj
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => download(l)}>
                  <Download className="mr-2 h-4 w-4" /> Pobierz CSV
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setOpen(isOpen ? null : l.id)}>
                  {isOpen ? <ChevronDown className="mr-1 h-4 w-4" /> : <ChevronRight className="mr-1 h-4 w-4" />}
                  Osoby
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <Tile label="Brutto" value={money(l.totals.gross)} />
                <Tile label="Do wypłaty" value={money(l.totals.net)} />
                <Tile label="ZUS do zapłaty" value={money(l.totals.zusToPay)} />
                <Tile label="Zaliczki PIT (PIT-4)" value={money(l.totals.pit)} />
                <Tile label="ZUS pracownika" value={money(l.totals.zusEmployee)} />
                <Tile label="ZUS pracodawcy" value={money(l.totals.zusEmployer)} />
                <Tile label="Zdrowotna" value={money(l.totals.health)} />
                <Tile label="Koszt pracodawcy" value={money(l.totals.employerCost)} />
              </div>
              {isOpen && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-3">Osoba</th>
                        <th className="py-1 pr-3">Umowa</th>
                        <th className="py-1 pr-3 text-right">Brutto</th>
                        <th className="py-1 pr-3 text-right">ZUS prac.</th>
                        <th className="py-1 pr-3 text-right">ZUS pracod.</th>
                        <th className="py-1 pr-3 text-right">Zdrowotna</th>
                        <th className="py-1 pr-3 text-right">PIT</th>
                        <th className="py-1 text-right">Do wypłaty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {l.entries.map((e, i) => (
                        <tr key={i}>
                          <td className="py-1.5 pr-3">{e.name}</td>
                          <td className="py-1.5 pr-3 text-muted-foreground">{e.contract}</td>
                          <td className="py-1.5 pr-3 text-right">{money(e.gross)}</td>
                          <td className="py-1.5 pr-3 text-right">{money(e.zusEmployee)}</td>
                          <td className="py-1.5 pr-3 text-right">{money(e.zusEmployer)}</td>
                          <td className="py-1.5 pr-3 text-right">{money(e.health)}</td>
                          <td className="py-1.5 pr-3 text-right">{money(e.pit)}</td>
                          <td className="py-1.5 text-right">{money(e.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  )
}
