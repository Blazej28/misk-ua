'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, Download, FileCheck2, FilePlus2, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useApp } from '@/lib/context'
import { formatCurrency } from '@/lib/utils'
import { ClientsPageTabs } from '@/components/nav/page-tabs'
import {
  JPK_STATE_LABEL,
  canBulkGenerate,
  stateCounts,
  type JpkClientRow,
  type JpkState,
} from '@/lib/jpk-klientow/core'

type Row = JpkClientRow & { period: string }
type Result = { company_id: string; name: string; ok: boolean; message: string }

const STYLE: Record<JpkState, string> = {
  na: 'text-muted-foreground',
  missing: 'border-amber-300 text-amber-700',
  file: 'border-sky-300 text-sky-700',
  sent: 'border-violet-300 text-violet-700',
  upo: 'border-emerald-300 text-emerald-700',
  rejected: 'border-red-300 text-red-700',
}
const ORDER: JpkState[] = ['missing', 'rejected', 'file', 'sent', 'upo', 'na']

function previousMonth() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** JPK i UPO klientów (Panel biura → „Terminy i płatności”): JPK_V7 za miesiąc u wszystkich klientów naraz. */
export default function JpkKlientowPage() {
  const router = useRouter()
  const { userCompanies, setActiveCompany } = useApp()
  const [month, setMonth] = useState(previousMonth)
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<'' | 'generate' | 'refresh'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [results, setResults] = useState<Result[]>([])
  const [filter, setFilter] = useState<JpkState | 'all'>('all')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/office/jpk?month=${month}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać')
      setRows(d.rows ?? [])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    setPicked(new Set())
    setResults([])
    load()
  }, [load])

  const counts = useMemo(() => stateCounts(rows), [rows])
  const visible = useMemo(
    () =>
      rows
        .filter(r => filter === 'all' || r.state === filter)
        .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name)),
    [rows, filter],
  )
  const pickable = visible.filter(r => canBulkGenerate(r.state))

  const togglePick = (id: string, on: boolean) =>
    setPicked(prev => {
      const n = new Set(prev)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })

  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/office/jpk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month, ...body }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Nie udało się')
    return d
  }

  const generate = async () => {
    const ids = [...picked]
    if (!ids.length) return
    setBusy('generate')
    setResults([])
    const all: Result[] = []
    try {
      // Po 5 firm naraz – żeby jedno wywołanie zmieściło się w limicie czasu
      for (let i = 0; i < ids.length; i += 5) {
        const d = await post({ action: 'generate', company_ids: ids.slice(i, i + 5) })
        all.push(...((d.results ?? []) as Result[]))
        setResults([...all])
      }
      const ok = all.filter(r => r.ok).length
      if (ok) toast.success(`Zapisano pliki JPK: ${ok} z ${ids.length}`)
      if (ok < all.length) toast.warning('Część plików nie powstała – szczegóły pod przyciskami')
      setPicked(new Set())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
      load()
    }
  }

  const refresh = async () => {
    setBusy('refresh')
    try {
      const d = await post({ action: 'refresh' })
      toast.success(d.waiting ? `Sprawdzono wysłane pliki: ${d.waiting}` : 'Nie ma plików czekających na UPO')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
      load()
    }
  }

  const open = (companyId: string) => {
    const c = userCompanies.find(x => x.id === companyId)
    if (c) setActiveCompany(c)
    router.push('/invoices/vat')
  }

  return (
    <div className="space-y-4">
      <ClientsPageTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <FileCheck2 className="h-6 w-6" /> JPK i UPO klientów
          </h1>
          <p className="text-sm text-muted-foreground">
            Plik JPK_V7 za miesiąc u wszystkich klientów naraz: kto ma plik, kto wysłał, gdzie jest UPO.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            aria-label="Miesiąc"
            type="month"
            value={month}
            onChange={e => e.target.value && setMonth(e.target.value)}
            className="w-44"
          />
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Odśwież">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={filter === 'all' ? 'default' : 'outline'} onClick={() => setFilter('all')}>
          Wszyscy ({rows.length})
        </Button>
        {ORDER.filter(s => counts[s] > 0).map(s => (
          <Button key={s} size="sm" variant={filter === s ? 'default' : 'outline'} onClick={() => setFilter(s)}>
            {JPK_STATE_LABEL[s]} ({counts[s]})
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Działania dla wielu klientów</CardTitle>
          <CardDescription>
            Wysyłka do MF zostaje przy każdym kliencie osobno (dane autoryzujące albo podpis są inne dla każdej firmy):
            „Otwórz” przechodzi do Rejestrów VAT i JPK tego klienta.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button onClick={generate} disabled={!picked.size || !!busy}>
            <FilePlus2 className="mr-1 h-4 w-4" />
            {busy === 'generate' ? 'Generuję…' : `Generuj JPK dla zaznaczonych (${picked.size})`}
          </Button>
          <Button variant="outline" onClick={refresh} disabled={!!busy || !counts.sent}>
            <RefreshCw className={`mr-1 h-4 w-4 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
            Sprawdź statusy i pobierz UPO
          </Button>
          <Button variant="outline" disabled={!counts.upo} asChild={!!counts.upo}>
            {counts.upo ? (
              <a href={`/api/office/jpk?month=${month}&zip=1`}>
                <Download className="mr-1 h-4 w-4" /> Pobierz wszystkie UPO (ZIP)
              </a>
            ) : (
              <span>
                <Download className="mr-1 inline h-4 w-4" /> Pobierz wszystkie UPO (ZIP)
              </span>
            )}
          </Button>
        </CardContent>
        {results.length > 0 && (
          <CardContent className="space-y-1 pt-0 text-sm">
            {results.map(r => (
              <div key={r.company_id} className={r.ok ? 'text-emerald-700' : 'text-red-700'}>
                {r.name}: {r.message}
              </div>
            ))}
          </CardContent>
        )}
      </Card>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-10 p-2">
                  <Checkbox
                    aria-label="Zaznacz wszystkie"
                    checked={pickable.length > 0 && pickable.every(r => picked.has(r.company_id))}
                    onCheckedChange={v => setPicked(v ? new Set(pickable.map(r => r.company_id)) : new Set())}
                  />
                </th>
                <th className="p-2">Klient</th>
                <th className="p-2">Okres</th>
                <th className="p-2">Stan</th>
                <th className="p-2 text-right">Do zapłaty / nadwyżka</th>
                <th className="p-2 text-right">Sprzedaż / zakupy</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {visible.map(r => (
                <tr key={r.company_id} className="border-b last:border-0">
                  <td className="p-2">
                    {canBulkGenerate(r.state) && (
                      <Checkbox
                        aria-label={`Zaznacz ${r.name}`}
                        checked={picked.has(r.company_id)}
                        onCheckedChange={v => togglePick(r.company_id, !!v)}
                      />
                    )}
                  </td>
                  <td className="p-2">
                    <div className="font-medium">{r.name}</div>
                    {r.nip && <div className="text-xs text-muted-foreground">NIP {r.nip}</div>}
                  </td>
                  <td className="p-2">{r.period === 'K' ? 'kwartalnie' : 'miesięcznie'}</td>
                  <td className="p-2">
                    <Badge variant="outline" className={STYLE[r.state]}>
                      {JPK_STATE_LABEL[r.state]}
                    </Badge>
                    {r.test_only && <div className="text-xs text-muted-foreground">wysłany tylko na test MF</div>}
                    {r.file?.purpose === 2 && <div className="text-xs text-muted-foreground">korekta</div>}
                  </td>
                  <td className="p-2 text-right">
                    {r.file?.has_declaration
                      ? r.file.to_pay > 0
                        ? formatCurrency(r.file.to_pay)
                        : r.file.excess > 0
                          ? `nadwyżka ${formatCurrency(r.file.excess)}`
                          : formatCurrency(0)
                      : r.file
                        ? 'bez deklaracji'
                        : ''}
                  </td>
                  <td className="p-2 text-right">{r.file ? `${r.file.sales_count} / ${r.file.purchase_count}` : ''}</td>
                  <td className="whitespace-nowrap p-2 text-right">
                    {r.state === 'upo' && r.submission_id && (
                      <Button variant="ghost" size="sm" asChild>
                        <a href={`/api/mf/wysylka?company_id=${r.company_id}&id=${r.submission_id}&download=upo`}>
                          UPO
                        </a>
                      </Button>
                    )}
                    {r.state !== 'na' && (
                      <Button variant="outline" size="sm" onClick={() => open(r.company_id)}>
                        Otwórz <ArrowRight className="ml-1 h-4 w-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {!visible.length && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-muted-foreground">
                    {loading ? 'Wczytuję…' : 'Brak klientów'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
