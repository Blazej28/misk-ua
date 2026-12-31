'use client'

import { useEffect, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { money } from '@/components/invoicing/invoice-payments-panel'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import { parseNumber } from '@/lib/it-projects/core'
import { proportional, type InvoiceSplitData } from '@/lib/it-projects/invoice-split-core'
import { round2 } from '@/lib/utils'
import { SELECT_CLASS } from './service-dialog'

interface Row {
  project_id: string
  cost: number | null
  value: string
}
const comma = (n: number) => String(n).replace('.', ',')

/**
 * Faktura z Zakupów ↔ usługi projektów: wybór faktury i miesiąca, propozycja podziału według kosztów usług,
 * kwoty do poprawy. Jeden projekt z całą kwotą = zwykłe przypisanie; niepodzielona reszta = koszt ogólny.
 */
export function InvoiceSplitDialog({
  companyId,
  serviceId: initialService = null,
  month: initialMonth = null,
  invoiceId: initialInvoice = null,
  onClose,
  onSaved,
}: {
  companyId: string
  serviceId?: string | null
  month?: string | null
  /** Otwarte z faktury: faktura jest już wybrana */
  invoiceId?: string | null
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const [query, setQuery] = useState({ service: initialService, month: initialMonth, invoice: initialInvoice })
  const [data, setData] = useState<InvoiceSplitData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let off = false
    setLoading(true)
    const sp = new URLSearchParams({ company_id: companyId })
    if (query.service) sp.set('service_id', query.service)
    if (query.month) sp.set('month', query.month)
    if (query.invoice) sp.set('invoice_id', query.invoice)
    api<InvoiceSplitData>(`/api/projects/invoice-split?${sp}`)
      .then(d => {
        if (off) return
        setData(d)
        setRows(d.rows.map(r => ({ project_id: r.project_id, cost: r.cost, value: r.net ? comma(r.net) : '' })))
        setError(null)
      })
      .catch(e => !off && setError((e as Error).message))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [companyId, query])

  const invoice = data?.invoices.find(i => i.id === data.invoice_id) ?? null
  const net = invoice?.net ?? 0
  const amounts = rows.map(r => parseNumber(r.value) ?? 0)
  const invalid = amounts.some(a => Number.isNaN(a))
  const rest = invalid ? 0 : round2(net - amounts.reduce((a, b) => a + b, 0))
  const suggested = data?.invoices.filter(i => i.suggested) ?? []
  const others = data?.invoices.filter(i => !i.suggested) ?? []
  const free = data?.projects.filter(p => !rows.some(r => r.project_id === p.id)) ?? []

  const option = (i: InvoiceSplitData['invoices'][number]) => (
    <option key={i.id} value={i.id}>
      {[i.issue_date, i.seller, i.number, money(i.net, i.currency)].filter(Boolean).join(' · ')}
    </option>
  )

  const save = async () => {
    if (!data || !invoice) return
    if (invoice.assigned && !window.confirm('Ta faktura ma już projekt albo podział. Zastąpić go nowym?')) return
    setBusy(true)
    try {
      await api('/api/projects/invoice-split', {
        method: 'POST',
        body: JSON.stringify({
          invoice_id: invoice.id,
          // Usługa, z której otwarto okno, ma pierwszeństwo przed przedstawicielem portalu
          service_id: query.service ?? data.service_id,
          month: data.month,
          shares: rows.map((r, i) => ({ project_id: r.project_id, net: amounts[i] })),
        }),
      })
      toast.success(amounts.filter(a => a > 0).length > 1 ? 'Faktura rozbita na projekty' : 'Faktura połączona')
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initialInvoice ? 'Rozbij według kosztów usług' : 'Połącz z fakturą'}</DialogTitle>
          <DialogDescription>
            Faktura może być na jeden projekt albo na kilka. Kwoty podpowiadamy z kosztów usług w wybranym miesiącu,
            możesz je zmienić.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !data ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
          </p>
        ) : !data.groups.length ? (
          <p className="text-sm text-muted-foreground">
            Żaden projekt nie ma jeszcze usług. Dodaj je na karcie projektu w sekcji „Usługi i koszty”.
          </p>
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="split-portal">Portal</Label>
                <select
                  id="split-portal"
                  className={SELECT_CLASS}
                  value={data.service_id ?? ''}
                  disabled={!!initialService}
                  onChange={e => setQuery(q => ({ ...q, service: e.target.value }))}
                >
                  {data.groups.map(g => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="split-month">Koszty z miesiąca</Label>
                <Input
                  id="split-month"
                  type="month"
                  value={data.month}
                  onChange={e => e.target.value && setQuery(q => ({ ...q, month: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="split-invoice">Faktura z Zakupów</Label>
              <select
                id="split-invoice"
                className={SELECT_CLASS}
                value={data.invoice_id ?? ''}
                disabled={!!initialInvoice}
                onChange={e => setQuery(q => ({ ...q, invoice: e.target.value || null }))}
              >
                {!invoice && <option value="">Wybierz fakturę</option>}
                {suggested.length > 0 && <optgroup label="Pasujące">{suggested.map(option)}</optgroup>}
                {others.length > 0 && <optgroup label="Pozostałe">{others.map(option)}</optgroup>}
              </select>
              {!data.invoices.length && (
                <p className="text-xs text-muted-foreground">
                  W Zakupach nie ma faktury z tego miesiąca ani dwóch następnych. Dodaj ją w Zakupach i wróć tutaj.
                </p>
              )}
            </div>

            {invoice && (
              <div className={loading ? 'opacity-50' : ''}>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1 font-medium">Projekt</th>
                      <th className="py-1 text-right font-medium">Koszt usług</th>
                      <th className="py-1 pl-3 font-medium">Z faktury, netto</th>
                      <th className="py-1 text-right font-medium">%</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const name = data.projects.find(p => p.id === r.project_id)?.name ?? ''
                      return (
                        <tr key={r.project_id} className="border-t">
                          <td className="py-1.5 pr-2">{name}</td>
                          <td className="whitespace-nowrap py-1.5 text-right tabular-nums text-muted-foreground">
                            {r.cost === null ? '—' : money(r.cost, invoice.currency)}
                          </td>
                          <td className="py-1.5 pl-3">
                            <Input
                              className="h-8 w-28 text-right tabular-nums"
                              inputMode="decimal"
                              aria-label={`Kwota: ${name}`}
                              value={r.value}
                              onChange={e =>
                                setRows(list => list.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
                              }
                            />
                          </td>
                          <td className="py-1.5 text-right tabular-nums text-muted-foreground">
                            {net && !Number.isNaN(amounts[i]) ? Math.round((amounts[i] / net) * 100) : 0}%
                          </td>
                          <td className="py-1.5 text-right">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Usuń z podziału"
                              aria-label={`Usuń z podziału: ${name}`}
                              onClick={() => setRows(list => list.filter((_, j) => j !== i))}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                    <tr className="border-t text-muted-foreground">
                      <td className="py-1.5" colSpan={2}>
                        Reszta: koszt ogólny firmy
                      </td>
                      <td
                        className={`py-1.5 pl-3 tabular-nums ${rest < 0 ? 'font-medium text-destructive' : ''}`}
                        data-testid="split-rest"
                      >
                        {money(rest, invoice.currency)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                    <tr className="border-t font-medium">
                      <td className="py-1.5" colSpan={2}>
                        Faktura netto
                      </td>
                      <td className="py-1.5 pl-3 tabular-nums">{money(net, invoice.currency)}</td>
                      <td colSpan={2} />
                    </tr>
                  </tbody>
                </table>
                {rest < 0 && (
                  <p className="text-xs text-destructive">Suma projektów jest większa niż kwota netto faktury.</p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <select
                    className={`${SELECT_CLASS} sm:w-56`}
                    aria-label="Dodaj projekt do podziału"
                    value=""
                    onChange={e => {
                      const project_id = e.target.value
                      if (project_id) setRows(list => [...list, { project_id, cost: null, value: '' }])
                    }}
                  >
                    <option value="">+ Dodaj projekt</option>
                    {free.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {rest !== 0 && !invalid && amounts.some(a => a > 0) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9"
                      onClick={() => {
                        const parts = proportional(net, amounts)
                        setRows(list => list.map((r, i) => ({ ...r, value: parts[i] ? comma(parts[i]) : '' })))
                      }}
                    >
                      Rozdziel całą fakturę proporcjonalnie
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <Button
            disabled={busy || loading || !invoice || invalid || rest < 0 || !amounts.some(a => a > 0)}
            onClick={save}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz podział
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Anuluj
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
