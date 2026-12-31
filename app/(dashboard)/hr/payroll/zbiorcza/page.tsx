'use client'

import { APP_LOCALE } from '@/lib/country'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, FileSpreadsheet, Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { buildXlsx, type XCell } from '@/lib/export/xlsx-write'
import { SUMMARY_COLUMNS, SUMMARY_WIDTHS, type SheetRow } from '@/lib/hr/payroll-summary-sheet'
import type { SummaryTotals } from '@/lib/hr/payroll-summary'

type Resp = {
  month: string
  lists: { id: string; name: string; status: string; selected: boolean }[]
  totals: SummaryTotals
  people: number
  rows: SheetRow[]
  fileName: string
}

const PRINT_CSS = `
  @page { size: A4 landscape; margin: 8mm; }
  .lpz-table { border-collapse: collapse; width: 100%; font-size: 10px; line-height: 1.25; color: #111; }
  .lpz-table td { padding: 1px 4px; vertical-align: top; white-space: nowrap; }
  .lpz-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .lpz-table tbody.lpz-item { break-inside: avoid; page-break-inside: avoid; }
  .lpz-table tbody.lpz-item tr:first-child td { border-top: 1px solid #999; padding-top: 3px; }
  .lpz-table tr.lpz-head td { border-top: 1.5px solid #111; border-bottom: 1.5px solid #111; font-weight: 600; white-space: normal; }
  .lpz-table tr.lpz-title td { font-size: 14px; font-weight: 700; padding: 6px 4px; text-align: center; }
  .lpz-table tr.lpz-person-sum td { background: #f4f4f5; }
  .lpz-table tr.lpz-total-head td { border-top: 1.5px solid #111; border-bottom: 1px solid #111; font-weight: 600; white-space: normal; }
  .lpz-table tr.lpz-sign td { padding-top: 6px; }
  .lpz-table td.lbl { color: #555; }
  .lpz-sheet { background: white; color: #111; padding: 10mm; box-shadow: 0 1px 4px rgba(0,0,0,.15); overflow-x: auto; }
  @media print {
    .lpz-sheet { padding: 0; box-shadow: none; overflow: visible; }
    .lpz-table thead { display: table-header-group; }
  }
`

// kolumny z etykietami (E, R, Zal., Suma:…) – reszta z liczbami wyrównana do prawej
const LABEL_COLS = new Set([5, 7, 9, 11])

const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const val = (c: XCell) => (c && typeof c === 'object' ? c.v : c)
const isBold = (c: XCell) => !!(c && typeof c === 'object' && c.bold)

function prevMonth() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function PayrollSummaryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      }
    >
      <SummaryView />
    </Suspense>
  )
}

function SummaryView() {
  const sp = useSearchParams()
  const router = useRouter()
  const { activeCompany } = useApp()
  const listParam = sp.get('list')
  const [month, setMonth] = useState(sp.get('month') ?? (listParam ? '' : prevMonth()))
  const [selected, setSelected] = useState<string[] | null>(listParam ? [listParam] : null)
  const [data, setData] = useState<Resp | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!activeCompany?.id) return
    setLoading(true)
    try {
      const q = new URLSearchParams({ companyId: activeCompany.id })
      if (month) q.set('month', month)
      if (selected) q.set('lists', selected.join(','))
      else if (listParam && !month) q.set('list', listParam)
      const res = await fetch(`/api/hr/payroll/summary?${q}`)
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się przygotować zestawienia')
      setData(j)
      if (!month && j.month) setMonth(j.month)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [activeCompany?.id, month, selected, listParam])

  useEffect(() => {
    load()
  }, [load])

  const changeMonth = (m: string) => {
    setSelected(null)
    setMonth(m)
    router.replace(`/hr/payroll/zbiorcza?month=${m}`)
  }

  const toggle = (id: string) => {
    const cur = selected ?? data?.lists.filter(l => l.selected).map(l => l.id) ?? []
    setSelected(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id])
  }

  const headIdx = data?.rows.findIndex(r => r.kind === 'head') ?? -1
  const groups = useMemo(() => {
    // wiersze jednej pozycji (od item-first do item-last) w osobnym <tbody>, żeby nie dzieliły się między strony
    const out: { item: boolean; rows: SheetRow[] }[] = []
    let cur: SheetRow[] | null = null
    for (const r of (data?.rows ?? []).slice(headIdx + 1)) {
      if (r.kind === 'item-first') {
        cur = [r]
        out.push({ item: true, rows: cur })
      } else if ((r.kind === 'item' || r.kind === 'item-last') && cur) {
        cur.push(r)
        if (r.kind === 'item-last') cur = null
      } else {
        cur = null
        out.push({ item: false, rows: [r] })
      }
    }
    return out
  }, [data, headIdx])

  const downloadXlsx = () => {
    if (!data) return
    const bytes = buildXlsx({ name: 'Lista płac zbiorcza', rows: data.rows.map(r => r.cells), widths: SUMMARY_WIDTHS })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    )
    a.download = `${data.fileName}.xlsx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  const renderRow = (r: SheetRow, key: string | number) => {
    const span = r.kind === 'company' || r.kind === 'title'
    if (span)
      return (
        <tr key={key} className={`lpz-${r.kind}`}>
          <td
            colSpan={SUMMARY_COLUMNS}
            className={r.kind === 'title' ? '' : 'whitespace-normal'}
            style={r.kind === 'company' ? { whiteSpace: 'normal' } : undefined}
          >
            {isBold(r.cells[0]) ? <strong>{String(val(r.cells[0]) ?? '')}</strong> : String(val(r.cells[0]) ?? '')}
          </td>
        </tr>
      )
    if (r.kind === 'gap')
      return (
        <tr key={key}>
          <td colSpan={SUMMARY_COLUMNS}>&nbsp;</td>
        </tr>
      )
    const cells = Array.from({ length: SUMMARY_COLUMNS }, (_, i) => r.cells[i])
    return (
      <tr key={key} className={`lpz-${r.kind}`}>
        {cells.map((c, i) => {
          const v = val(c)
          const num = typeof v === 'number'
          const text = num ? fmt(v as number) : v === null || v === undefined ? '' : String(v)
          const sig = text === 'Podpis'
          return (
            <td
              key={i}
              className={`${num ? 'num' : ''} ${LABEL_COLS.has(i) && !num ? 'lbl' : ''}`}
              style={i === 1 || r.kind === 'sign' ? { whiteSpace: 'normal' } : undefined}
            >
              {sig ? (
                <span className="inline-block min-w-[110px] border-b border-dotted border-neutral-500 text-[9px] text-neutral-500">
                  Podpis
                </span>
              ) : isBold(c) ? (
                <strong>{text}</strong>
              ) : (
                text
              )}
            </td>
          )
        })}
      </tr>
    )
  }

  return (
    <div className="space-y-4">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-2 mb-1">
            <Link href={listParam ? `/hr/payroll/${listParam}` : '/hr/payroll/lists'}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              {listParam ? 'Wróć do listy płac' : 'Listy wynagrodzeń'}
            </Link>
          </Button>
          <h1 className="text-3xl font-bold tracking-tight">Lista płac zbiorcza</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Wszystkie listy płac i rachunki z miesiąca w jednym zestawieniu: elementy wypłaty, składki pracownika i
            płatnika, PPK, podatek, zdrowotna i kwoty do wypłaty, z podsumowaniem i miejscem na podpisy.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="lpz-month">Miesiąc</Label>
            <Input
              id="lpz-month"
              type="month"
              value={month}
              onChange={e => e.target.value && changeMonth(e.target.value)}
              className="w-44"
            />
          </div>
          <Button variant="outline" onClick={() => window.print()} disabled={!data?.totals.items}>
            <Printer className="mr-2 h-4 w-4" />
            Drukuj / PDF
          </Button>
          <Button variant="outline" onClick={downloadXlsx} disabled={!data?.totals.items}>
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Pobierz Excel (XLSX)
          </Button>
        </div>
      </div>

      {data && (
        <Card className="print:hidden">
          <CardContent className="space-y-2 pt-4 text-sm">
            {data.lists.length ? (
              <>
                <p className="font-medium">Listy z tego miesiąca w zestawieniu:</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {data.lists.map(l => (
                    <label key={l.id} className="inline-flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={l.selected} onChange={() => toggle(l.id)} />
                      {l.name}
                    </label>
                  ))}
                </div>
                <p className="text-muted-foreground">
                  {data.people} {data.people === 1 ? 'osoba' : 'osób'}, {data.totals.items} poz. · do wypłaty{' '}
                  {fmt(data.totals.net)} грн (przelew {fmt(data.totals.bank)} грн, gotówka {fmt(data.totals.cash)} грн).
                  Przelew – gdy osoba ma w kartotece numer konta.
                </p>
              </>
            ) : (
              <p>
                Brak list płac w tym miesiącu. Utwórz listę w{' '}
                <Link className="underline" href="/hr/payroll/new">
                  Listy wynagrodzeń → „Nowa lista”
                </Link>{' '}
                i kliknij „Nalicz listę płac”.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {loading && !data ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : data && data.totals.items > 0 ? (
        <div className="lpz-sheet">
          <table className="lpz-table">
            <tbody>{data.rows.slice(0, Math.max(0, headIdx)).map((r, ri) => renderRow(r, ri))}</tbody>
          </table>
          <table className="lpz-table">
            {headIdx >= 0 && <thead>{renderRow(data.rows[headIdx], 'h')}</thead>}
            {groups.map((g, gi) => (
              <tbody key={gi} className={g.item ? 'lpz-item' : undefined}>
                {g.rows.map((r, ri) => renderRow(r, ri))}
              </tbody>
            ))}
          </table>
        </div>
      ) : null}
    </div>
  )
}
