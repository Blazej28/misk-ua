'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Hash, Loader2, SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api } from '@/lib/http/client'
import { InfoTip } from '@/components/personal/info-tip'
import { monthLabelLower } from '@/lib/months'
import { COMPANY_TAX_FORM_SHORT, type CompanyTaxForm } from '@/lib/tax-forms'
import { COUNTERS, sumCounts, type CounterKey, type Counts } from '@/lib/office/counters-core'

interface ClientCounts {
  company_id: string
  name: string
  nip: string | null
  tax_form: string | null
  counts: Counts
  documents: number
  fee: number | null
  fee_per_document: number | null
}
interface CountersData {
  hidden: CounterKey[]
  can_see_fee: boolean
  clients: ClientCounts[]
}

const zl = (n: number | null) =>
  n == null ? '—' : `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const num = (n: number) => (n ? n.toLocaleString(APP_LOCALE) : '—')

function csvDownload(name: string, rows: (string | number | null)[][]) {
  const text = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/** Zakładka „Liczniki dokumentów”: ile faktur, zapisów, pracowników i deklaracji miał każdy klient w miesiącu. */
export function DocumentCounters({ month, officeId = '' }: { month: string; officeId?: string }) {
  const [data, setData] = useState<CountersData | null>(null)
  const [hidden, setHidden] = useState<CounterKey[]>([])
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    setData(null)
    try {
      const d = await api<CountersData>(`/api/office/counters?month=${month}&office=${encodeURIComponent(officeId)}`)
      setData(d)
      setHidden(d.hidden)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [month, officeId])
  useEffect(() => {
    load()
  }, [load])

  const toggle = async (key: CounterKey, show: boolean) => {
    const next = show ? hidden.filter(k => k !== key) : [...hidden, key]
    setHidden(next)
    try {
      await api('/api/office/counters', { method: 'POST', body: JSON.stringify({ hidden: next }) })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const showAll = async () => {
    setHidden([])
    try {
      await api('/api/office/counters', { method: 'POST', body: JSON.stringify({ hidden: [] }) })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const visible = COUNTERS.filter(c => !hidden.includes(c.key))
  const clients = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = data?.clients ?? []
    return q ? list.filter(c => c.name.toLowerCase().includes(q) || (c.nip ?? '').includes(q)) : list
  }, [data, query])
  const total = useMemo(() => sumCounts(clients.map(c => c.counts)), [clients])
  const totalDocs = clients.reduce((s, c) => s + c.documents, 0)
  const showFee = !!data?.can_see_fee

  const exportCsv = () => {
    if (!data) return
    csvDownload(`liczniki-dokumentow-${month}.csv`, [
      [
        'Klient',
        'NIP',
        'Forma opodatkowania',
        ...visible.map(c => c.label),
        'Dokumenty razem',
        ...(showFee ? ['Opłata miesięczna (грн)', 'Opłata na dokument (грн)'] : []),
      ],
      ...clients.map(c => [
        c.name,
        c.nip,
        c.tax_form ? (COMPANY_TAX_FORM_SHORT[c.tax_form as CompanyTaxForm] ?? c.tax_form) : '',
        ...visible.map(v => c.counts[v.key]),
        c.documents,
        ...(showFee ? [c.fee, c.fee_per_document] : []),
      ]),
    ])
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          <Hash className="h-4 w-4" /> Liczniki dokumentów – {monthLabelLower(month)}
          <InfoTip>
            Ile pracy było przy każdym kliencie w miesiącu, liczone z danych w programie: faktury sprzedaży i zakupu,
            korekty, zapisy w księgach, operacje bankowe, pracownicy, listy płac, deklaracje ZUS, JPK i PIT, środki
            trwałe. To podstawy, od których biura zwykle liczą opłatę. Przyciskiem „Liczniki” ukryjesz te, których nie
            potrzebujesz – wybór zapamiętuje się na Twoim koncie. „Dokumenty razem” to faktury sprzedaży i zakupu, inne
            dokumenty i raporty kasy fiskalnej.
          </InfoTip>
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Szukaj klienta lub NIP…"
            className="h-8 sm:w-52"
            aria-label="Szukaj klienta"
          />
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline">
                <SlidersHorizontal className="mr-1 h-4 w-4" /> Liczniki ({visible.length}/{COUNTERS.length})
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium">Pokaż liczniki</span>
                <Button size="sm" variant="ghost" className="h-7" onClick={showAll} disabled={!hidden.length}>
                  Pokaż wszystkie
                </Button>
              </div>
              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {COUNTERS.map(c => (
                  <label key={c.key} className="flex cursor-pointer items-start gap-2 text-sm">
                    <Checkbox
                      checked={!hidden.includes(c.key)}
                      onCheckedChange={v => toggle(c.key, v === true)}
                      className="mt-0.5"
                    />
                    <span>
                      {c.label}
                      <span className="block text-xs text-muted-foreground">{c.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={!data}>
            <Download className="mr-1 h-4 w-4" /> CSV
          </Button>
        </div>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        {!data ? (
          <div className="flex justify-center p-6">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : clients.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {data.clients.length ? 'Brak klientów pasujących do wyszukiwania.' : 'Brak klientów w panelu biura.'}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="sticky left-0 bg-card p-2 font-medium">Klient</th>
                {visible.map(c => (
                  <th key={c.key} className="p-2 text-right font-medium" title={c.hint}>
                    {c.label}
                  </th>
                ))}
                <th className="p-2 text-right font-medium">Dokumenty razem</th>
                {showFee && (
                  <th
                    className="p-2 text-right font-medium"
                    title="Opłata miesięczna z zakładki Rentowność klientów ÷ dokumenty razem"
                  >
                    Opłata na dokument
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {clients.map(c => (
                <tr key={c.company_id} className="border-b last:border-0">
                  <td className="sticky left-0 bg-card p-2">
                    <div className="font-medium">{c.name}</div>
                    {c.tax_form && c.tax_form !== 'not_set' && (
                      <div className="text-xs text-muted-foreground">
                        {COMPANY_TAX_FORM_SHORT[c.tax_form as CompanyTaxForm] ?? c.tax_form}
                      </div>
                    )}
                  </td>
                  {visible.map(v => (
                    <td key={v.key} className="p-2 text-right tabular-nums">
                      {num(c.counts[v.key])}
                    </td>
                  ))}
                  <td className="p-2 text-right font-semibold tabular-nums">{num(c.documents)}</td>
                  {showFee && (
                    <td className="p-2 text-right whitespace-nowrap tabular-nums">{zl(c.fee_per_document)}</td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/40 font-semibold">
                <td className="sticky left-0 bg-muted p-2">Razem ({clients.length})</td>
                {visible.map(v => (
                  <td key={v.key} className="p-2 text-right tabular-nums">
                    {num(total[v.key])}
                  </td>
                ))}
                <td className="p-2 text-right tabular-nums">{num(totalDocs)}</td>
                {showFee && <td className="p-2" />}
              </tr>
            </tfoot>
          </table>
        )}
      </CardContent>
    </Card>
  )
}
