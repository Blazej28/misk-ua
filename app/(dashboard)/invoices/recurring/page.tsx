'use client'

import { HOME_CURRENCY_SHORT } from '@/lib/invoicing/home-currency'

import { InvoicingContextBanner } from '@/components/office/invoicing-context-banner'
import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Coins, Gauge, Loader2, Play, Repeat, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PeriodConflict, type PeriodConflictInfo } from '@/components/invoicing/period-conflict'
import { PricingForm } from '@/components/billing/pricing-form'
import { UsagePicker, USAGE_OPTIONS } from '@/components/billing/usage-picker'
import { useCompanyFromQuery } from '@/lib/use-company-from-query'
import { InfoTip } from '@/components/personal/info-tip'
import { todayWarsaw } from '@/lib/hr/contract-period'

interface Schedule {
  id: string
  name: string
  frequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  interval_count: number
  next_run: string
  end_date: string | null
  max_count: number | null
  generated_count: number
  auto_issue: boolean
  auto_ksef: boolean
  auto_email: boolean
  active: boolean
  last_error: string | null
  last_invoice_id: string | null
  template_invoice_id: string | null
  template: {
    id: string
    number: string | null
    buyer_name: string | null
    gross_total: number
    currency: string
  } | null
  last_invoice: { id: string; number: string | null } | null
  usage_company_id: string | null
  usage_items: string[] | null
  usage_company: { id: string; name: string } | null
  buyer_company: { id: string; name: string } | null
  conflict: PeriodConflictInfo | null
  service_price_mode?: 'net' | 'gross'
  service_items:
    { name: string; quantity: number; unit_price: number; vat_rate: string; source?: string | null }[] | null
}

const FREQ: Record<Schedule['frequency'], string> = {
  weekly: 'co tydzień',
  monthly: 'co miesiąc',
  quarterly: 'co kwartał',
  yearly: 'co rok',
}

export default function RecurringInvoicesPage() {
  return (
    <Suspense fallback={null}>
      <RecurringInvoices />
    </Suspense>
  )
}

function RecurringInvoices() {
  const { activeCompany } = useApp()
  useCompanyFromQuery()
  const [showPricing, setShowPricing] = useState(false)
  const [usageEdit, setUsageEdit] = useState<{ s: Schedule; companyId: string | null; items: string[] } | null>(null)
  const [rows, setRows] = useState<Schedule[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!activeCompany) return
    try {
      const r = await api<{ schedules: Schedule[] }>(`/api/invoicing/recurring?company_id=${activeCompany.id}`)
      setRows(r.schedules)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [activeCompany])
  useEffect(() => {
    load()
  }, [load])

  const update = async (s: Schedule, patch: Partial<Schedule>) => {
    try {
      await api(`/api/invoicing/recurring/${s.id}`, { method: 'PUT', body: JSON.stringify(patch) })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const runNow = async (s: Schedule) => {
    if (s.next_run <= todayWarsaw() && !window.confirm(`Utworzyć teraz fakturę z datą ${s.next_run}?`)) return
    setBusy(s.id)
    try {
      const send = (draft: boolean) =>
        api<{ number?: string; error?: string; skipped?: boolean }>(`/api/invoicing/recurring/${s.id}/run`, {
          method: 'POST',
          body: JSON.stringify({ draft }),
        })
      const r = await send(false).catch(e => {
        // Termin w przyszłości: faktury nie wystawiamy, można przygotować szkic
        const future = (e as { data?: { future?: boolean } }).data?.future
        if (future && window.confirm(`${(e as Error).message}\n\nUtworzyć teraz szkic do sprawdzenia?`))
          return send(true)
        throw e
      })
      if (r.number) toast.success(`Wystawiono ${r.number}`)
      else if (r.skipped) toast.info('W tym okresie nie ma nic do zapłaty – termin przeszedł na następny')
      else toast.info('Utworzono szkic faktury')
      if (r.error) toast.warning(r.error)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
      await load()
    } finally {
      setBusy(null)
    }
  }
  const remove = async (s: Schedule) => {
    if (!window.confirm(`Usunąć harmonogram „${s.name}”? Wystawione faktury zostaną.`)) return
    try {
      await api(`/api/invoicing/recurring/${s.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const saveUsage = async () => {
    if (!usageEdit) return
    await update(usageEdit.s, {
      usage_company_id: usageEdit.companyId,
      usage_items: usageEdit.items,
    } as Partial<Schedule>)
    setUsageEdit(null)
  }

  if (!activeCompany) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <InvoicingContextBanner />
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link aria-label="Wstecz" href="/invoices">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">
            Faktury cykliczne{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Nowy harmonogram ustawisz przyciskiem „Cyklicznie” na wystawionej fakturze. Faktury powstają codziennie
              rano.
            </InfoTip>
          </h1>
        </div>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => setShowPricing(v => !v)}>
          <Coins className="mr-2 h-4 w-4" /> Cennik zużycia
        </Button>
      </div>
      {showPricing && (
        <div className="rounded-lg border p-4">
          <p className="mb-3 text-sm font-medium">
            Cennik zużycia (doliczany do faktur cyklicznych z włączonym zużyciem)
          </p>
          <PricingForm companyId={activeCompany.id} />
        </div>
      )}
      {rows === null ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <Repeat className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 font-medium">Brak faktur cyklicznych</p>
          <p className="text-sm text-muted-foreground">
            Otwórz fakturę, którą wystawiasz regularnie, i kliknij „Cyklicznie”.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nazwa</TableHead>
                <TableHead>Wzór</TableHead>
                <TableHead>Częstotliwość</TableHead>
                <TableHead>Następna</TableHead>
                <TableHead>Wystawiono</TableHead>
                <TableHead>Aktywna</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(s => (
                <TableRow key={s.id}>
                  <TableCell>
                    <p className="font-medium">{s.name}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {!s.auto_issue && <Badge variant="outline">szkic</Badge>}
                      {s.auto_ksef && <Badge variant="secondary">KSeF</Badge>}
                      {s.auto_email && <Badge variant="secondary">e-mail</Badge>}
                      {s.usage_company && (s.usage_items?.length ?? 0) > 0 && (
                        <Badge
                          variant="secondary"
                          title={(s.usage_items ?? [])
                            .map(k => USAGE_OPTIONS.find(o => o.key === k)?.label ?? k)
                            .join(', ')}
                        >
                          + zużycie: {s.usage_company.name}
                        </Badge>
                      )}
                    </div>
                    {s.conflict ? (
                      <PeriodConflict scheduleId={s.id} conflict={s.conflict} onDone={load} />
                    ) : (
                      s.last_error && <p className="mt-1 text-xs text-destructive">{s.last_error}</p>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.buyer_company && !s.template_invoice_id ? (
                      <>
                        <span>Usługi biura</span>
                        <p className="text-xs text-muted-foreground">
                          {s.buyer_company.name} ·{' '}
                          {(s.service_items ?? [])
                            .filter(i => !i.source || i.source === 'fixed')
                            .reduce((a, i) => a + i.quantity * i.unit_price, 0)
                            .toFixed(2)}{' '}
                          {s.service_price_mode === 'gross' ? 'PLN brutto' : 'PLN netto'}
                          {(s.service_items ?? []).some(i => i.source && i.source !== 'fixed') ? ' + zmienne' : ''}
                        </p>
                      </>
                    ) : s.template ? (
                      <Link href={`/invoices/sales/${s.template.id}`} className="text-primary hover:underline">
                        {s.template.number ?? 'szkic'}
                      </Link>
                    ) : (
                      <span className="text-destructive">usunięta</span>
                    )}
                    {s.template && (
                      <p className="text-xs text-muted-foreground">
                        {s.template.buyer_name} · {Number(s.template.gross_total).toFixed(2)} {s.template.currency}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.interval_count > 1 ? `co ${s.interval_count} × ` : ''}
                    {FREQ[s.frequency]}
                    {s.end_date ? <p className="text-xs text-muted-foreground">do {s.end_date}</p> : null}
                    {s.max_count ? <p className="text-xs text-muted-foreground">maks. {s.max_count} faktur</p> : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{s.active ? s.next_run : '—'}</TableCell>
                  <TableCell className="text-sm">
                    {s.generated_count}
                    {s.last_invoice && (
                      <p className="text-xs">
                        ostatnia:{' '}
                        <Link href={`/invoices/sales/${s.last_invoice.id}`} className="text-primary hover:underline">
                          {s.last_invoice.number ?? 'szkic'}
                        </Link>
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Switch checked={s.active} onCheckedChange={v => update(s, { active: v })} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Utwórz teraz"
                      disabled={!s.active || busy === s.id}
                      onClick={() => runNow(s)}
                    >
                      {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Doliczanie zużycia"
                      onClick={() => setUsageEdit({ s, companyId: s.usage_company_id, items: s.usage_items ?? [] })}
                    >
                      <Gauge className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" title="Usuń" onClick={() => remove(s)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Dialog open={!!usageEdit} onOpenChange={o => !o && setUsageEdit(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Doliczanie zużycia</DialogTitle>
            <DialogDescription>{usageEdit?.s.name}</DialogDescription>
          </DialogHeader>
          {usageEdit && (
            <UsagePicker
              companyId={usageEdit.companyId}
              items={usageEdit.items}
              excludeCompanyId={activeCompany.id}
              onChange={v => setUsageEdit({ ...usageEdit, ...v })}
            />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setUsageEdit(null)}>
              Anuluj
            </Button>
            <Button onClick={saveUsage}>Zapisz</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
