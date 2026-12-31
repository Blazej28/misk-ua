'use client'

import { APP_LOCALE } from '@/lib/country'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Download, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  COST_KINDS,
  type Cells,
  type CommunicationCosts,
  type CostGroup,
  type CostKind,
} from '@/lib/billing/communication-costs-core'
import { noFormula } from '@/lib/security/csv-safe'

/**
 * Panel superadmina → „Koszty komunikacji”: kto ile wysłał (osoby i firmy) i ile kosztuje każdy rodzaj komunikacji,
 * w porównaniu z poprzednim miesiącem. Dane: lib/billing/communication-costs.ts.
 */

const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7)
}
const monthLabel = (m: string) =>
  new Date(`${m}-15T00:00:00Z`).toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' })
const num = (n: number) => n.toLocaleString(APP_LOCALE)
const zl = (n: number) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.1 ? 4 : 2 })} zł`

/** Zdjęcia i dokumenty: pliki z WhatsAppa i odczyty AI (także z aplikacji) to dwie różne liczby. */
const quantity = (kind: CostKind, cells: Cells) => {
  const c = cells[kind]
  if (!c) return '0'
  if (kind !== 'photos' && kind !== 'documents') return num(c.count)
  return `${num(c.sent)} z WhatsAppa · ${num(c.count)} odczytów AI`
}

type View = 'people' | 'companies' | 'kinds'
const VIEWS: [View, string][] = [
  ['people', 'Osoby'],
  ['companies', 'Firmy'],
  ['kinds', 'Rodzaje'],
]

const COLUMNS: { label: string; title: string; value: (g: CostGroup) => number }[] = [
  {
    label: 'Wysłał razem',
    title: 'Wiadomości, pliki i głosówki na WhatsAppie oraz pytania w aplikacji',
    value: g => g.sent,
  },
  { label: 'Zdjęcia', title: 'Zdjęcia wysłane na WhatsAppie', value: g => g.cells.photos?.sent ?? 0 },
  { label: 'Dokumenty', title: 'Pliki wysłane na WhatsAppie', value: g => g.cells.documents?.sent ?? 0 },
  { label: 'Głosówki', title: 'Nagrania', value: g => g.cells.voice?.count ?? 0 },
  {
    label: 'Pytania do MiSKi',
    title: 'W aplikacji i na WhatsAppie',
    value: g => (g.cells.ask_app?.count ?? 0) + (g.cells.ask_whatsapp?.count ?? 0),
  },
  {
    label: 'Dostał od MiSKi',
    title: 'Odpowiedzi i powiadomienia WhatsApp – za każdą płacimy Meta',
    value: g => (g.cells.wa_reply?.count ?? 0) + (g.cells.wa_notice?.count ?? 0) + (g.cells.wa_marketing?.count ?? 0),
  },
]

function KindTable({ cells, previous }: { cells: Cells; previous?: Cells }) {
  const total = Object.values(cells).reduce((s, c) => s + c.pln, 0)
  const rows = COST_KINDS.filter(k => cells[k.key] || previous?.[k.key])
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="p-2 font-medium">Rodzaj</th>
            <th className="p-2 text-right font-medium">Ile</th>
            <th className="p-2 text-right font-medium">Koszt</th>
            <th className="p-2 text-right font-medium">Udział</th>
            {previous && <th className="p-2 text-right font-medium">Poprzedni miesiąc</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(k => (
            <tr key={k.key} className="border-t">
              <td className="p-2">
                {k.label}
                <div className="text-xs text-muted-foreground">{k.hint}</div>
              </td>
              <td className="p-2 text-right tabular-nums">{quantity(k.key, cells)}</td>
              <td className="p-2 text-right font-medium tabular-nums">{zl(cells[k.key]?.pln ?? 0)}</td>
              <td className="p-2 text-right tabular-nums">
                {total > 0 ? `${Math.round(((cells[k.key]?.pln ?? 0) / total) * 100)}%` : '—'}
              </td>
              {previous && <td className="p-2 text-right tabular-nums">{zl(previous[k.key]?.pln ?? 0)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function GroupTable({ groups, people }: { groups: CostGroup[]; people: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!groups.length) return <p className="p-4 text-sm text-muted-foreground">Brak danych w tym miesiącu.</p>
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="bg-card text-xs text-muted-foreground">
          <tr>
            <th className="p-2 text-left font-medium">{people ? 'Osoba' : 'Firma'}</th>
            {COLUMNS.map(c => (
              <th key={c.label} className="p-2 text-right font-medium" title={c.title}>
                {c.label}
              </th>
            ))}
            <th className="p-2 text-right font-medium">Koszt</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(g => (
            <Fragment key={g.key}>
              <tr className="border-t">
                <td className="p-2">
                  <button
                    type="button"
                    className="flex items-start gap-1 text-left font-medium hover:underline"
                    aria-expanded={open === g.key}
                    onClick={() => setOpen(o => (o === g.key ? null : g.key))}
                  >
                    {open === g.key ? (
                      <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>
                      {g.name}
                      {g.companies.length > 0 && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {g.companies.slice(0, 3).join(', ')}
                          {g.companies.length > 3 && ` i ${g.companies.length - 3} więcej`}
                        </span>
                      )}
                    </span>
                  </button>
                </td>
                {COLUMNS.map(c => (
                  <td key={c.label} className="p-2 text-right tabular-nums">
                    {num(c.value(g))}
                  </td>
                ))}
                <td className="p-2 text-right font-semibold tabular-nums">{zl(g.pln)}</td>
              </tr>
              {open === g.key && (
                <tr className="bg-muted/40">
                  <td colSpan={COLUMNS.length + 2} className="p-2">
                    <KindTable cells={g.cells} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function downloadCsv(data: CommunicationCosts, view: View) {
  const esc = (v: string) => `"${noFormula(v).replace(/"/g, '""')}"`
  const dec = (n: number) => n.toFixed(4).replace('.', ',')
  const lines =
    view === 'kinds'
      ? COST_KINDS.map(k => {
          const c = data.kinds[k.key]
          return [esc(k.label), c?.count ?? 0, c?.sent ?? 0, dec(c?.pln ?? 0), dec(data.previous[k.key]?.pln ?? 0)]
        })
      : data[view].map(g => [
          esc(g.name),
          esc(g.companies.join(', ')),
          ...COLUMNS.map(c => c.value(g)),
          ...COST_KINDS.map(k => dec(g.cells[k.key]?.pln ?? 0)),
          dec(g.pln),
        ])
  const head =
    view === 'kinds'
      ? ['Rodzaj', 'Ile', 'Pliki z WhatsAppa', 'Koszt zł', 'Poprzedni miesiąc zł']
      : [
          view === 'people' ? 'Osoba' : 'Firma',
          'Firmy',
          ...COLUMNS.map(c => c.label),
          ...COST_KINDS.map(k => `${k.label} zł`),
          'Koszt zł',
        ]
  const text = '\ufeff' + [head.map(esc).join(';'), ...lines.map(l => l.join(';'))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = `koszty-komunikacji-${view}-${data.month}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

function Card({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

export default function CommunicationCostsPage() {
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<CommunicationCosts | null>(null)
  const [view, setView] = useState<View>('people')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (m: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/nimda/koszty-komunikacji?month=${m}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Nie udało się pobrać danych')
      setData(json as CommunicationCosts)
    } catch (e) {
      setError((e as Error).message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(month)
  }, [month, load])

  const groups = useMemo(() => {
    if (!data || view === 'kinds') return []
    const q = query.trim().toLowerCase()
    return data[view].filter(g => !q || [g.name, ...g.companies].some(n => n.toLowerCase().includes(q)))
  }, [data, view, query])

  const people = data?.people.filter(p => p.sent > 0) ?? []
  const totalSent = people.reduce((s, p) => s + p.sent, 0)

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <Link href="/nimda" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" /> Panel
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">Koszty komunikacji</h1>
        <p className="text-sm text-muted-foreground">
          Kto ile wysłał w miesiącu i ile nas kosztują wiadomości, zdjęcia, dokumenty, głosówki i rozmowy z MiSKą.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Poprzedni miesiąc"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-40 text-center font-medium">{monthLabel(month)}</span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Następny miesiąc"
            disabled={month >= thisMonth()}
            onClick={() => setMonth(m => shiftMonth(m, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <Button variant="outline" onClick={() => void load(month)} disabled={loading}>
          {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
          Odśwież
        </Button>
        <Button variant="outline" onClick={() => data && downloadCsv(data, view)} disabled={!data}>
          <Download className="mr-1 h-4 w-4" /> Pobierz CSV
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Card
              label="Koszt w miesiącu"
              value={zl(data.real_pln)}
              hint={`${zl(data.total_pln)} bez bezpłatnej puli Meta`}
            />
            <Card label="Osoby, które coś wysłały" value={num(people.length)} />
            <Card
              label="Wysłali razem"
              value={num(totalSent)}
              hint={people.length ? `średnio ${num(Math.round(totalSent / people.length))} na osobę` : undefined}
            />
            <Card
              label="Bezpłatne odpowiedzi Meta"
              value={`${num(data.replies.free)} z 1000`}
              hint={`oszczędność ${zl(data.replies.free_pln)}`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1" role="group" aria-label="Widok">
              {VIEWS.map(([key, label]) => (
                <Button
                  key={key}
                  size="sm"
                  variant={view === key ? 'default' : 'outline'}
                  aria-pressed={view === key}
                  onClick={() => setView(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
            {view !== 'kinds' && (
              <Input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Szukaj osoby lub firmy…"
                aria-label="Szukaj osoby lub firmy"
                className="max-w-xs"
              />
            )}
          </div>

          {view === 'kinds' ? (
            <div className="rounded-lg border">
              <KindTable cells={data.kinds} previous={data.previous} />
            </div>
          ) : (
            <GroupTable key={view} groups={groups} people={view === 'people'} />
          )}

          <p className="text-xs text-muted-foreground">
            Liczymy od 22.12.2026; wcześniejsze próby nie wchodzą do raportu. Koszt osób, firm i rodzajów liczymy po
            pełnej cenie Meta, bez bezpłatnej puli 1000 odpowiedzi w miesiącu, żeby było widać, ile zapłacimy przy
            większym ruchu. AI: koszt zapisany przy każdym użyciu, kurs USD {data.usd_pln.toLocaleString(APP_LOCALE)}{' '}
            zł. Miejsca na pliki tu nie ma: jest w{' '}
            <Link href="/nimda/zuzycie-firm" className="underline">
              Zużyciu firm
            </Link>
            .{data.unpriced && ' Część użyć AI jest z modelu bez ceny w cenniku i nie ma tu kosztu.'}
          </p>
        </>
      )}
    </div>
  )
}
