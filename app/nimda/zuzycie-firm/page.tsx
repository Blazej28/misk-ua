'use client'

import { useProgramPaths } from '@/lib/platform/program-paths'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import type { CompanyFootprint, FootprintReport } from '@/lib/billing/company-footprint'
import { noFormula } from '@/lib/security/csv-safe'

const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7)
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString(APP_LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const num = (n: number) => n.toLocaleString(APP_LOCALE)
const zl = (n: number) => `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
function size(b: number) {
  if (!b) return '0'
  if (b < 1024) return `${b} B`
  if (b < 1024 ** 2) return `${(b / 1024).toLocaleString(APP_LOCALE, { maximumFractionDigits: 0 })} KB`
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 })} MB`
  return `${(b / 1024 ** 3).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} GB`
}

const waMiska = (r: CompanyFootprint) =>
  r.usage.whatsapp_in + r.usage.whatsapp_out + r.usage.whatsapp_notification + r.usage.whatsapp_marketing
const docs = (r: CompanyFootprint) => r.usage.sales_invoices + r.usage.ksef_invoices + r.usage.cost_invoices
const toClients = (r: CompanyFootprint) => r.messages.sms + r.messages.whatsapp + r.messages.email
/** Nasz koszt zewnętrzny: AI + operator SMS/WhatsApp (dla wiadomości firm do klientów). */
const ownCost = (r: CompanyFootprint) => r.ai.pln + r.messages.provider_cost

type Col = {
  key: string
  label: string
  title?: string
  value: (r: CompanyFootprint) => number
  show: (r: CompanyFootprint) => ReactNode
  csv: (r: CompanyFootprint) => string
}

const dec = (n: number) => n.toFixed(2).replace('.', ',')
const COLS: Col[] = [
  {
    key: 'ai_q',
    label: 'Pytania MiSKi',
    value: r => r.ai.questions,
    show: r => num(r.ai.questions),
    csv: r => String(r.ai.questions),
  },
  {
    key: 'ai_t',
    label: 'Tokeny AI',
    title: 'MiSKa i inne funkcje AI (OCR, faktury z WhatsAppa…)',
    value: r => r.ai.tokens,
    show: r => num(r.ai.tokens),
    csv: r => String(r.ai.tokens),
  },
  {
    key: 'ai_c',
    label: 'Koszt AI',
    title: 'Koszt tokenów wg cennika modeli, przeliczony kursem NBP',
    value: r => r.ai.pln,
    show: r => (
      <span title={r.ai.unpriced ? 'Część tokenów z modelu bez ceny w cenniku' : undefined}>
        {zl(r.ai.pln)}
        {r.ai.unpriced && <span className="text-amber-700 dark:text-amber-400">*</span>}
      </span>
    ),
    csv: r => dec(r.ai.pln),
  },
  {
    key: 'f_m',
    label: 'Pliki w miesiącu',
    title: 'Ile plików firma dodała w tym miesiącu (XML z KSeF, Moje dokumenty, załączniki)',
    value: r => r.files.month_bytes,
    show: r => size(r.files.month_bytes),
    csv: r => String(r.files.month_bytes),
  },
  {
    key: 'f_t',
    label: 'Pliki łącznie',
    title: 'Wszystkie pliki firmy na koniec miesiąca',
    value: r => r.files.total_bytes,
    show: r => size(r.files.total_bytes),
    csv: r => String(r.files.total_bytes),
  },
  {
    key: 't_o',
    label: 'Pobrane pliki',
    title:
      'Pełne pliki otwarte lub pobrane w miesiącu (PDF, oryginały zdjęć, „Pobierz oryginał”) – za to płacimy transfer',
    value: r => r.transfer?.original_bytes ?? 0,
    show: r =>
      r.transfer ? (
        <span>
          {size(r.transfer.original_bytes)}
          <span className="block text-[11px] text-muted-foreground">{num(r.transfer.original_count)} razy</span>
        </span>
      ) : (
        '—'
      ),
    csv: r => String(r.transfer?.original_bytes ?? ''),
  },
  {
    key: 't_p',
    label: 'Podglądy zdjęć',
    title: 'Lekkie podglądy dużych zdjęć pokazane w miesiącu zamiast oryginałów',
    value: r => r.transfer?.preview_bytes ?? 0,
    show: r =>
      r.transfer ? (
        <span>
          {size(r.transfer.preview_bytes)}
          <span className="block text-[11px] text-muted-foreground">{num(r.transfer.preview_count)} razy</span>
        </span>
      ) : (
        '—'
      ),
    csv: r => String(r.transfer?.preview_bytes ?? ''),
  },
  {
    key: 'db',
    label: 'Baza danych',
    title: 'Dane firmy we wszystkich tabelach (stan na dziś, bez plików)',
    value: r => r.db?.bytes ?? 0,
    show: r =>
      r.db ? (
        <span
          title={[
            `${num(r.db.rows)} wierszy`,
            ...r.db.top.map(t => `${t.table}: ${num(t.rows)} wierszy, ${size(t.bytes)}`),
          ].join('\n')}
        >
          {size(r.db.bytes)}
          <span className="block text-[11px] text-muted-foreground">{num(r.db.rows)} wierszy</span>
        </span>
      ) : (
        '—'
      ),
    csv: r => String(r.db?.bytes ?? ''),
  },
  {
    key: 'wa',
    label: 'WhatsApp z MiSKą',
    title: 'Wiadomości odebrane i wysłane na numerze MiSKi',
    value: waMiska,
    show: r => num(waMiska(r)),
    csv: r => String(waMiska(r)),
  },
  {
    key: 'cl',
    label: 'Do klientów firmy',
    title: 'SMS / WhatsApp / e-mail wysłane przez firmę do jej klientów',
    value: toClients,
    show: r =>
      toClients(r) ? (
        <span title={`SMS ${r.messages.sms} · WhatsApp ${r.messages.whatsapp} · e-mail ${r.messages.email}`}>
          {num(toClients(r))}
          <span className="block text-[11px] text-muted-foreground">
            {r.messages.sms} SMS · {r.messages.whatsapp} WA
          </span>
        </span>
      ) : (
        '0'
      ),
    csv: r => `${r.messages.sms}/${r.messages.whatsapp}/${r.messages.email}`,
  },
  {
    key: 'docs',
    label: 'Dokumenty',
    title: 'Faktury sprzedaży + pobrane z KSeF + kosztowe z OCR',
    value: docs,
    show: r => num(docs(r)),
    csv: r => String(docs(r)),
  },
  {
    key: 'own',
    label: 'Nasz koszt',
    title: 'AI + koszt operatora SMS/WhatsApp',
    value: ownCost,
    show: r => zl(ownCost(r)),
    csv: r => dec(ownCost(r)),
  },
  {
    key: 'amount',
    label: 'Wg cennika',
    title: 'Ile wyszłoby z cennika w Rozliczeniach aplikacji (netto) + opłaty za wiadomości do klientów',
    value: r => (r.amount ?? 0) + r.messages.price,
    show: r => (r.amount === null ? '—' : zl(r.amount + r.messages.price)),
    csv: r => (r.amount === null ? '' : dec(r.amount + r.messages.price)),
  },
]

/**
 * Zużycie firm (superadmin): w jednej tabeli AI, pliki, baza danych, wiadomości i szacunek wg cennika,
 * z wyborem miesiąca, sortowaniem i eksportem CSV. Cennik i faktury za zużycie są w /nimda/rozliczenia.
 */
export default function CompanyFootprintPage() {
  const P = useProgramPaths()
  const [month, setMonth] = useState(thisMonth())
  const [data, setData] = useState<FootprintReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'own', desc: true })
  const [query, setQuery] = useState('')
  const [hideDemo, setHideDemo] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/nimda/zuzycie-firm?month=${month}`, { cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `Błąd ${r.status}`)
      setData(j)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month])
  useEffect(() => {
    load()
  }, [load])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (data?.rows ?? []).filter(
      r =>
        (!hideDemo || !r.company.is_demo) &&
        (!q || r.company.name.toLowerCase().includes(q) || (r.company.nip ?? '').includes(q)),
    )
    if (sort.key === 'name')
      return [...list].sort((a, b) => a.company.name.localeCompare(b.company.name, 'pl') * (sort.desc ? -1 : 1))
    const col = COLS.find(c => c.key === sort.key)
    return col ? [...list].sort((a, b) => (col.value(a) - col.value(b)) * (sort.desc ? -1 : 1)) : list
  }, [data, query, hideDemo, sort])

  const totals = useMemo(
    () => Object.fromEntries(COLS.map(c => [c.key, rows.reduce((s, r) => s + c.value(r), 0)])),
    [rows],
  )

  const toggleSort = (key: string) =>
    setSort(s => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' }))

  const exportCsv = () => {
    const esc = (v: string) => `"${noFormula(v).replace(/"/g, '""')}"`
    const head = ['Miesiąc', 'Firma', 'NIP', 'Demo', ...COLS.map(c => c.label), 'Wiersze w bazie']
    const lines = rows.map(r =>
      [
        month,
        esc(r.company.name),
        r.company.nip ?? '',
        r.company.is_demo ? 'tak' : '',
        ...COLS.map(c => c.csv(r)),
        String(r.db?.rows ?? ''),
      ].join(';'),
    )
    const blob = new Blob(['﻿' + [head.map(esc).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `zuzycie-firm-${month}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const SortIcon = ({ k }: { k: string }) =>
    sort.key === k ? (
      sort.desc ? (
        <ArrowDown className="inline h-3 w-3" />
      ) : (
        <ArrowUp className="inline h-3 w-3" />
      )
    ) : null

  const totalShow = (key: string) => {
    const v = totals[key] ?? 0
    if (key === 'ai_c' || key === 'own' || key === 'amount') return zl(v)
    if (key === 'f_m' || key === 'f_t' || key === 'db' || key === 't_o' || key === 't_p') return size(v)
    return num(v)
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 p-4 text-foreground md:p-8">
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <Link
            href={P.href('/nimda')}
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">Zużycie firm</h1>
          <p className="text-sm text-muted-foreground">
            AI, pliki (przechowywanie i transfer), baza danych i wiadomości każdej firmy w miesiącu – do szacowania i
            obciążania kosztami. Cennik:{' '}
            <Link href={P.href('/nimda/rozliczenia')} className="underline hover:text-foreground">
              Rozliczenia aplikacji
            </Link>
            , szczegóły AI:{' '}
            <Link href={P.href('/nimda/koszt-miski')} className="underline hover:text-foreground">
              Koszt MiSKi
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex h-9 items-center rounded-md border border-border bg-card"
            role="group"
            aria-label="Miesiąc"
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-foreground/85 hover:text-foreground"
              onClick={() => setMonth(shiftMonth(month, -1))}
              aria-label="Poprzedni miesiąc"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-[9.5rem] px-1 text-center text-sm font-medium capitalize text-foreground tabular-nums">
              {monthLabel(month)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-foreground/85 hover:text-foreground disabled:opacity-30"
              onClick={() => setMonth(shiftMonth(month, 1))}
              disabled={month >= thisMonth()}
              aria-label="Następny miesiąc"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={load} disabled={loading} className="border-border bg-card">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}{' '}
            Odśwież
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={!rows.length}
            className="border-border bg-card"
          >
            <Download className="mr-2 h-4 w-4" /> Pobierz CSV
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Szukaj firmy lub NIP…"
            className="border-border bg-card pl-8"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground/85">
          <Checkbox checked={hideDemo} onCheckedChange={v => setHideDemo(v === true)} /> Ukryj konta demo
        </label>
        {data && !data.db_available && (
          <span className="text-xs text-amber-700 dark:text-amber-400">
            Rozmiar bazy pojawi się po migracji „rozmiar danych firm”.
          </span>
        )}
        {data && !data.transfer_available && (
          <span className="text-xs text-amber-700 dark:text-amber-400">
            Pobrane pliki pojawią się po migracji „transfer plików firm”.
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ['Koszt AI', totalShow('ai_c')],
          ['Pliki dodane w miesiącu', totalShow('f_m')],
          ['Pobrane pliki (transfer)', totalShow('t_o')],
          ['Baza danych firm', totalShow('db')],
          ['Wg cennika (netto)', totalShow('amount')],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[960px] text-xs">
          <thead className="bg-card text-muted-foreground">
            <tr>
              <th className="w-[18%] min-w-[180px] p-2 text-left">
                <button type="button" onClick={() => toggleSort('name')} className="font-medium hover:text-foreground">
                  Firma <SortIcon k="name" />
                </button>
              </th>
              {COLS.map(c => (
                <th key={c.key} className="p-2 text-right align-bottom" title={c.title}>
                  <button
                    type="button"
                    onClick={() => toggleSort(c.key)}
                    className="font-medium leading-tight hover:text-foreground"
                  >
                    {c.label} <SortIcon k={c.key} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={COLS.length + 1} className="p-6 text-center text-muted-foreground">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Liczenie zużycia (może potrwać kilkanaście
                  sekund)…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={COLS.length + 1} className="p-6 text-center text-muted-foreground">
                  Brak firm
                </td>
              </tr>
            ) : (
              rows.map(r => (
                <tr key={r.company.id} className="border-t border-border hover:bg-card/60">
                  <td className="p-2">
                    <p className="line-clamp-2 font-medium" title={r.company.name}>
                      {r.company.name}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {r.company.nip ? `NIP ${r.company.nip}` : 'brak NIP'}
                      {r.company.is_demo && ' · demo'}
                    </p>
                  </td>
                  {COLS.map(c => (
                    <td key={c.key} className="whitespace-nowrap p-2 text-right tabular-nums">
                      {c.show(r)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="border-t border-border bg-card font-semibold">
              <tr>
                <td className="p-2">Razem ({rows.length})</td>
                {COLS.map(c => (
                  <td key={c.key} className="whitespace-nowrap p-2 text-right tabular-nums">
                    {totalShow(c.key)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Koszt AI liczony z tokenów i cennika modeli (kurs USD/PLN {data ? data.usd_pln.toLocaleString(APP_LOCALE) : '…'}
        {data?.rate_source === 'fallback' ? ', zapasowy' : ' NBP'}). „Baza danych” to rozmiar wierszy firmy we
        wszystkich tabelach na dziś (bez indeksów i plików), najedź na wartość, by zobaczyć największe tabele. „Pobrane
        pliki” to pełne pliki oddane firmie w miesiącu (transfer Vercel ok. 0,25–0,30 USD/GB), „Podglądy zdjęć” to
        lekkie wersje dużych zdjęć pokazywane zamiast oryginałów; superadmina nie liczymy. „Nasz koszt” to AI + opłaty
        operatora SMS/WhatsApp; hosting i baza nie są w nim ujęte.
      </p>
    </div>
  )
}
