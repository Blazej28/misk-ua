'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  ShoppingCart,
  Unlink,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { UI } from '@/components/ecommerce/ui-texts'
import { useApp } from '@/lib/context'
import { readImportFile } from '@/lib/import/read-file'
import type { Cell } from '@/lib/import/tabular'

interface Conn {
  id: string
  platform: string
  account_name: string | null
  sandbox: boolean
  settings: { vat_rate: string; invoice_for: 'required' | 'all' }
  sync_from: string | null
  last_sync_at: string | null
  last_error: string | null
  partial?: boolean
}
interface Order {
  id: string
  platform: string
  external_id: string
  order_date: string
  status: string | null
  buyer_login: string | null
  buyer_name: string | null
  buyer_company: string | null
  buyer_nip: string | null
  invoice_required: boolean
  payment_provider: string | null
  paid_amount: number | null
  total: number
  currency: string
  lines: { name: string; qty: number }[]
  invoice_source: 'app' | 'ksef' | null
  invoice_id: string | null
  invoice_number: string | null
  invoice_mode: string | null
  ignored: boolean
}
interface Op {
  id: string
  provider: string
  kind: string
  op_type: string | null
  op_date: string
  amount: number
  currency: string
  fee: number | null
  participant: string | null
  description: string | null
  invoice_source: 'app' | 'ksef' | 'archive' | null
  invoice_id: string | null
  invoice_number: string | null
  payout_op_id: string | null
  bank_date: string | null
  status: 'new' | 'matched' | 'ignored'
  wallet: string | null
}

const VAT_RATES = UI.vatRates
const FILE_PROVIDERS = UI.fileProviders
const PROVIDER = UI.providerNames

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const datePl = (s: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('.') : '')
const money = (n: number, cur = UI.currency) =>
  new Intl.NumberFormat(UI.locale, { style: 'currency', currency: cur || UI.currency }).format(Number(n) || 0)
const invoiceHref = (source: string | null, id: string | null) =>
  source === 'app'
    ? `/invoices/sales/${id}?back=%2Fintegrations%2Fsprzedaz-online`
    : source === 'ksef'
      ? `/ksef/${id}?back=%2Fintegrations%2Fsprzedaz-online`
      : '/invoices?tab=sales'

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'warn' | 'ok' }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div
          className={`mt-1 text-lg font-semibold ${tone === 'warn' ? 'text-amber-700' : tone === 'ok' ? 'text-emerald-700' : ''}`}
        >
          {value}
        </div>
      </CardContent>
    </Card>
  )
}

function Period({
  from,
  to,
  setFrom,
  setTo,
}: {
  from: string
  to: string
  setFrom: (v: string) => void
  setTo: (v: string) => void
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div>
        <Label className="text-xs">{UI.from}</Label>
        <Input
          aria-label={UI.from}
          type="date"
          value={from}
          onChange={e => setFrom(e.target.value)}
          className="h-9 w-40"
        />
      </div>
      <div>
        <Label className="text-xs">{UI.to}</Label>
        <Input aria-label={UI.to} type="date" value={to} onChange={e => setTo(e.target.value)} className="h-9 w-40" />
      </div>
    </div>
  )
}

export default function ShopPageRoute() {
  return (
    <Suspense>
      <ShopPage />
    </Suspense>
  )
}

function ShopPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const sp = useSearchParams()
  const now = new Date()
  const [tab, setTab] = useState('orders')
  const [from, setFrom] = useState(ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)))
  const [to, setTo] = useState(ymd(now))
  const [syncing, setSyncing] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const err = sp.get('error')
    if (err) toast.error(err)
    if (sp.get('connected')) toast.success(UI.connected)
  }, [sp])

  const syncAll = async () => {
    if (!companyId) return
    setSyncing(true)
    try {
      const r = await api<{
        orders: number
        ops: number
        linked: { ordersToInvoices: number; payments: number; payoutsOnStatement: number }
        errors: string[]
        connections?: number
      }>('/api/ecommerce/sync', {
        method: 'POST',
        body: JSON.stringify({ companyId }),
      })
      // Bez żadnego połączenia nie ma skąd pobrać – zamiast „Pobrano: 0” prowadzimy do zakładki „Połączenia”
      if (r.connections === 0) {
        toast.warning(UI.noConnections)
        setTab('connections')
        return
      }
      toast.success([UI.synced(r.orders, r.ops), UI.linkedInfo(r.linked)].filter(Boolean).join('. '))
      for (const e of r.errors) toast.error(e)
      setReloadKey(k => k + 1)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  if (!companyId) return <p className="text-muted-foreground">{UI.selectCompany}</p>

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/integrations"
            className="mb-2 inline-flex items-center text-sm text-muted-foreground hover:underline"
          >
            <ArrowLeft className="mr-1 h-4 w-4" /> {UI.back}
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ShoppingCart className="h-6 w-6 text-orange-700 dark:text-orange-400" /> {UI.title}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{UI.intro}</p>
        </div>
        <Button onClick={syncAll} disabled={syncing}>
          {syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          {UI.syncAll}
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="orders">{UI.tabs.orders}</TabsTrigger>
          <TabsTrigger value="ops">{UI.tabs.ops}</TabsTrigger>
          <TabsTrigger value="fifo">{UI.tabs.fifo}</TabsTrigger>
          <TabsTrigger value="report">{UI.tabs.report}</TabsTrigger>
          <TabsTrigger value="connections">{UI.tabs.connections}</TabsTrigger>
        </TabsList>
        <TabsContent value="orders" className="mt-4">
          <OrdersTab companyId={companyId} from={from} to={to} setFrom={setFrom} setTo={setTo} reloadKey={reloadKey} />
        </TabsContent>
        <TabsContent value="ops" className="mt-4">
          <OpsTab companyId={companyId} from={from} to={to} setFrom={setFrom} setTo={setTo} reloadKey={reloadKey} />
        </TabsContent>
        <TabsContent value="fifo" className="mt-4">
          <FifoTab companyId={companyId} from={from} to={to} setFrom={setFrom} setTo={setTo} />
        </TabsContent>
        <TabsContent value="report" className="mt-4">
          <ReportTab companyId={companyId} />
        </TabsContent>
        <TabsContent value="connections" className="mt-4">
          <ConnectionsTab companyId={companyId} onSynced={() => setReloadKey(k => k + 1)} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

type PeriodProps = {
  companyId: string
  from: string
  to: string
  setFrom: (v: string) => void
  setTo: (v: string) => void
}

// Zamówienia

function OrdersTab({ companyId, from, to, setFrom, setTo, reloadKey }: PeriodProps & { reloadKey: number }) {
  const [rows, setRows] = useState<Order[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'noinvoice' | 'wants'>('all')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      const d = await api<{ orders: Order[] }>(`/api/ecommerce/orders?companyId=${companyId}&from=${from}&to=${to}`)
      setRows(d.orders)
    } catch (e) {
      setRows([])
      setError((e as Error).message)
    }
  }, [companyId, from, to])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  const visible = useMemo(
    () =>
      (rows ?? []).filter(o =>
        filter === 'all'
          ? true
          : filter === 'noinvoice'
            ? !o.invoice_id && !o.ignored
            : !o.invoice_id && !o.ignored && o.invoice_required,
      ),
    [rows, filter],
  )
  const stats = useMemo(() => {
    const live = (rows ?? []).filter(o => !o.ignored && o.status !== 'CANCELLED')
    return {
      total: live.reduce((s, o) => s + o.total, 0),
      count: live.length,
      noInvoice: live.filter(o => !o.invoice_id).length,
      wants: live.filter(o => !o.invoice_id && o.invoice_required).length,
    }
  }, [rows])

  const act = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      const r = await api<Record<string, unknown>>('/api/ecommerce/orders', {
        method: 'POST',
        body: JSON.stringify({ companyId, ...body }),
      })
      if (body.action === 'invoices') toast.success(UI.issueResult(r as Parameters<typeof UI.issueResult>[0]))
      setSel(new Set())
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const selectable = visible.filter(o => !o.invoice_id && !o.ignored)
  const toggle = (id: string) => setSel(s => (s.has(id) ? new Set([...s].filter(x => x !== id)) : new Set([...s, id])))

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label={UI.statTotal} value={money(stats.total)} />
        <Stat label={UI.statOrders} value={String(stats.count)} />
        <Stat label={UI.statNoInvoice} value={String(stats.noInvoice)} />
        <Stat label={UI.statWants} value={String(stats.wants)} tone={stats.wants ? 'warn' : 'ok'} />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Period from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <div className="flex flex-wrap gap-2">
          {(['all', 'noinvoice', 'wants'] as const).map(f => (
            <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>
              {f === 'all' ? UI.filterAll : f === 'noinvoice' ? UI.filterNoInvoice : UI.filterWantsInvoice}
            </Button>
          ))}
        </div>
      </div>
      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm">
          <span className="font-medium">{UI.selected(sel.size)}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => act({ action: 'invoices', ids: [...sel], issue: false })}
          >
            {UI.makeDrafts}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              window.confirm(UI.issueConfirm(sel.size)) && act({ action: 'invoices', ids: [...sel], issue: true })
            }
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {UI.issueInvoices}
          </Button>
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows === null ? (
        <p className="text-sm text-muted-foreground">{UI.loading}</p>
      ) : !visible.length ? (
        <p className="text-sm text-muted-foreground">{UI.ordersEmpty}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    aria-label="Zaznacz wszystkie"
                    checked={selectable.length > 0 && selectable.every(o => sel.has(o.id))}
                    onCheckedChange={v => setSel(v ? new Set(selectable.map(o => o.id)) : new Set())}
                  />
                </TableHead>
                <TableHead>{UI.colDate}</TableHead>
                <TableHead>{UI.colOrder}</TableHead>
                <TableHead>{UI.colBuyer}</TableHead>
                <TableHead className="text-right">{UI.colAmount}</TableHead>
                <TableHead>{UI.colPayment}</TableHead>
                <TableHead>{UI.colInvoice}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map(o => (
                <TableRow key={o.id} className={o.ignored ? 'opacity-50' : ''}>
                  <TableCell>
                    {!o.invoice_id && !o.ignored && (
                      <Checkbox
                        aria-label={`Zaznacz zamówienie ${o.external_id}`}
                        checked={sel.has(o.id)}
                        onCheckedChange={() => toggle(o.id)}
                      />
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{datePl(o.order_date)}</TableCell>
                  <TableCell className="max-w-[260px]">
                    <div className="truncate text-xs text-muted-foreground" title={o.external_id}>
                      {o.external_id.slice(0, 13)}…
                    </div>
                    <div className="truncate text-xs" title={o.lines.map(l => `${l.qty}× ${l.name}`).join('\n')}>
                      {o.lines.map(l => `${l.qty}× ${l.name}`).join(', ')}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    <div className="truncate">{o.buyer_company || o.buyer_name || o.buyer_login}</div>
                    <div className="text-xs text-muted-foreground">
                      {o.buyer_nip && `NIP ${o.buyer_nip} · `}
                      {o.invoice_required ? (
                        <span className="font-medium text-amber-700">{UI.wantsInvoice}</span>
                      ) : (
                        o.buyer_login
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium">
                    {money(o.total, o.currency)}
                  </TableCell>
                  <TableCell className="text-xs">
                    {[
                      PROVIDER[o.payment_provider?.toLowerCase() ?? ''] ?? o.payment_provider,
                      o.paid_amount == null ? null : money(o.paid_amount, o.currency),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {o.invoice_id ? (
                      <Link
                        href={invoiceHref(o.invoice_source, o.invoice_id)}
                        className="text-blue-700 hover:underline"
                      >
                        {o.invoice_number ?? UI.draft}
                      </Link>
                    ) : o.ignored ? (
                      <Badge variant="outline">{UI.ignored}</Badge>
                    ) : (
                      <span className="text-muted-foreground">{UI.noInvoice}</span>
                    )}
                    {o.invoice_mode === 'matched' && <div className="text-xs text-muted-foreground">{UI.matched}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {o.invoice_id ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        title={UI.unlink}
                        disabled={busy}
                        onClick={() => act({ action: 'unlink', id: o.id })}
                      >
                        <Unlink className="h-4 w-4" />
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => act({ action: o.ignored ? 'unignore' : 'ignore', id: o.id })}
                      >
                        {o.ignored ? UI.unskip : UI.skip}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

// Rozliczenia

function OpsTab({ companyId, from, to, setFrom, setTo, reloadKey }: PeriodProps & { reloadKey: number }) {
  const [rows, setRows] = useState<Op[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'payments' | 'unmatched' | 'payouts' | 'fees' | 'all'>('all')
  const [provider, setProvider] = useState(FILE_PROVIDERS[0].id)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const d = await api<{ ops: Op[] }>(`/api/ecommerce/ops?companyId=${companyId}&from=${from}&to=${to}`)
      setRows(d.ops)
    } catch (e) {
      setRows([])
      setError((e as Error).message)
    }
  }, [companyId, from, to])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  const upload = async (file: File) => {
    setUploading(true)
    try {
      const read = await readImportFile(file)
      if (read.kind !== 'table') throw new Error('CSV / XLSX')
      const cells: Cell[][] = read.rows.map(r => r.map(c => (c instanceof Date ? ymd(c) : (c ?? null))))
      const r = await api<{
        inserted: number
        duplicates: number
        skippedRows: number
        linked: { ordersToInvoices: number; payments: number; payoutsOnStatement: number }
      }>('/api/ecommerce/ops', {
        method: 'POST',
        body: JSON.stringify({ companyId, action: 'upload', provider, fileName: file.name, rows: cells }),
      })
      toast.success([UI.uploaded(r), UI.linkedInfo(r.linked)].filter(Boolean).join('. '))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const act = async (id: string, action: string) => {
    try {
      await api('/api/ecommerce/ops', { method: 'POST', body: JSON.stringify({ companyId, action, id }) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const stats = useMemo(() => {
    const all = rows ?? []
    const sum = (k: string) => all.filter(o => o.kind === k).reduce((s, o) => s + o.amount, 0)
    return {
      payments: sum('payment'),
      refunds: sum('refund'),
      fees: sum('fee') + all.reduce((s, o) => s + (o.fee ?? 0), 0),
      payouts: Math.abs(sum('payout')),
      unmatched: all.filter(o => o.kind === 'payment' && o.status === 'new').length,
    }
  }, [rows])
  const visible = useMemo(
    () =>
      (rows ?? []).filter(o =>
        filter === 'all'
          ? true
          : filter === 'payments'
            ? o.kind === 'payment' || o.kind === 'refund'
            : filter === 'unmatched'
              ? o.kind === 'payment' && o.status === 'new'
              : filter === 'payouts'
                ? o.kind === 'payout'
                : o.kind === 'fee' || !!o.fee,
      ),
    [rows, filter],
  )

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label={UI.statPayments} value={money(stats.payments)} />
        <Stat label={UI.statRefunds} value={money(stats.refunds)} />
        <Stat label={UI.statFees} value={money(stats.fees)} />
        <Stat label={UI.statPayouts} value={money(stats.payouts)} />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Period from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label className="text-xs">{UI.provider}</Label>
            <select
              aria-label={UI.provider}
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={provider}
              onChange={e => setProvider(e.target.value)}
            >
              {FILE_PROVIDERS.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,.xlsx"
            className="hidden"
            onChange={e => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {UI.upload}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {(['all', 'payments', 'unmatched', 'payouts', 'fees'] as const).map(f => (
          <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>
            {f === 'all'
              ? UI.filterAll
              : f === 'payments'
                ? UI.filterPayments
                : f === 'unmatched'
                  ? `${UI.filterUnmatched} (${stats.unmatched})`
                  : f === 'payouts'
                    ? UI.filterPayouts
                    : UI.filterFees}
          </Button>
        ))}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows === null ? (
        <p className="text-sm text-muted-foreground">{UI.loading}</p>
      ) : !visible.length ? (
        <p className="text-sm text-muted-foreground">{UI.opsEmpty}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{UI.colDate}</TableHead>
                <TableHead>{UI.provider}</TableHead>
                <TableHead>{UI.colKind}</TableHead>
                <TableHead>{UI.colWho}</TableHead>
                <TableHead className="text-right">{UI.colAmount}</TableHead>
                <TableHead>{UI.colLink}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map(o => (
                <TableRow key={o.id} className={o.status === 'ignored' ? 'opacity-50' : ''}>
                  <TableCell className="whitespace-nowrap">{datePl(o.op_date)}</TableCell>
                  <TableCell>{PROVIDER[o.provider] ?? o.provider}</TableCell>
                  <TableCell className="text-sm">
                    {UI.kind[o.kind] ?? o.kind}
                    {o.op_type && (
                      <div className="max-w-[180px] truncate text-xs text-muted-foreground">{o.op_type}</div>
                    )}
                  </TableCell>
                  <TableCell
                    className="max-w-[260px] truncate text-sm"
                    title={[o.participant, o.description].filter(Boolean).join(' · ')}
                  >
                    {[o.participant, o.description].filter(Boolean).join(' · ')}
                  </TableCell>
                  <TableCell
                    className={`whitespace-nowrap text-right font-medium ${o.amount < 0 ? 'text-red-700' : ''}`}
                  >
                    {money(o.amount, o.currency)}
                    {o.fee ? (
                      <div className="text-xs font-normal text-muted-foreground">{money(o.fee, o.currency)}</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {o.kind === 'payout' ? (
                      o.bank_date ? (
                        <span className="text-emerald-700">
                          <CheckCircle2 className="mr-1 inline h-3 w-3" />
                          {UI.onStatement(datePl(o.bank_date))}
                        </span>
                      ) : (
                        <span className="text-amber-700">{UI.waitingStatement}</span>
                      )
                    ) : o.kind === 'payment' ? (
                      o.invoice_id ? (
                        <Link
                          href={invoiceHref(o.invoice_source, o.invoice_id)}
                          className="text-blue-700 hover:underline"
                        >
                          {o.invoice_number ?? UI.draft}
                        </Link>
                      ) : (
                        <span className={o.status === 'ignored' ? 'text-muted-foreground' : 'text-amber-700'}>
                          {o.status === 'ignored' ? UI.ignored : UI.noInvoiceOp}
                        </span>
                      )
                    ) : null}
                    {o.kind !== 'payout' && o.wallet !== 'billing' && (
                      <div className="text-xs text-muted-foreground">
                        {o.payout_op_id ? UI.inPayout : UI.waitingPayout}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {o.kind === 'payment' && o.status === 'matched' && (
                      <Button size="icon" variant="ghost" title={UI.unlink} onClick={() => act(o.id, 'unmatch')}>
                        <Unlink className="h-4 w-4" />
                      </Button>
                    )}
                    {o.kind === 'payment' && o.status !== 'matched' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => act(o.id, o.status === 'ignored' ? 'unignore' : 'ignore')}
                      >
                        {o.status === 'ignored' ? UI.unskip : UI.skip}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

// Koszt sprzedaży (FIFO)

interface FifoData {
  report: {
    cogs: number
    otherIssues: number
    stockValue: number
    shortages: { item: string; date: string; qty: number; invoice: string | null }[]
    items: { id: string; name: string; unit: string; stock: number; value: number; soldQty: number; cogs: number }[]
  }
  unmatched: {
    saleRef: string
    invoiceNumber: string | null
    date: string | null
    lineNo: number
    name: string
    qty: number
    sku: string | null
    key: string
  }[]
  items: { id: string; name: string; unit: string }[]
}

function FifoTab({ companyId, from, to, setFrom, setTo }: PeriodProps) {
  const [data, setData] = useState<FifoData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [since, setSince] = useState(`${new Date().getFullYear()}-01-01`)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      setData(await api<FifoData>(`/api/invoicing/warehouse/fifo?companyId=${companyId}&from=${from}&to=${to}`))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [companyId, from, to])
  useEffect(() => {
    load()
  }, [load])

  const scan = async () => {
    setBusy(true)
    try {
      let total = { scanned: 0, moves: 0, unmatched: 0 }
      for (let i = 0; i < 20; i++) {
        const r = await api<{ scanned: number; moves: number; unmatched: number; remaining: boolean }>(
          '/api/invoicing/warehouse/fifo',
          { method: 'POST', body: JSON.stringify({ companyId, action: 'scan', since }) },
        )
        total = {
          scanned: total.scanned + r.scanned,
          moves: total.moves + r.moves,
          unmatched: total.unmatched + r.unmatched,
        }
        if (!r.remaining) break
      }
      toast.success(UI.scanned(total))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const pair = async (u: FifoData['unmatched'][number], itemId: string) => {
    try {
      const r = await api<{ moves: number }>('/api/invoicing/warehouse/fifo', {
        method: 'POST',
        body: JSON.stringify({ companyId, action: 'pair', key: u.key, sku: u.sku, itemId, name: u.name }),
      })
      toast.success(UI.paired(r.moves))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const skip = async (u: FifoData['unmatched'][number]) => {
    try {
      await api('/api/invoicing/warehouse/fifo', {
        method: 'POST',
        body: JSON.stringify({ companyId, action: 'skip', saleRef: u.saleRef, lineNo: u.lineNo }),
      })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  // jedna nazwa = jeden wybór (te same nazwy z wielu faktur razem)
  const groups = useMemo(() => {
    const m = new Map<string, FifoData['unmatched']>()
    for (const u of data?.unmatched ?? []) m.set(u.key, [...(m.get(u.key) ?? []), u])
    return [...m.values()]
  }, [data])

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">{UI.fifoIntro}</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Period from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label className="text-xs">{UI.scanSince}</Label>
            <Input
              aria-label={UI.scanSince}
              type="date"
              value={since}
              onChange={e => setSince(e.target.value)}
              className="h-9 w-40"
            />
          </div>
          <Button onClick={scan} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {UI.scan}
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label={UI.cogs} value={money(data.report.cogs)} />
            <Stat label={UI.stockValue} value={money(data.report.stockValue)} />
            <Stat label={UI.otherIssues} value={money(data.report.otherIssues)} />
            <Stat
              label={UI.shortages}
              value={String(data.report.shortages.length)}
              tone={data.report.shortages.length ? 'warn' : 'ok'}
            />
          </div>
          {groups.length > 0 && (
            <Card className="border-amber-300">
              <CardHeader>
                <CardTitle className="text-base">{UI.unmatchedTitle}</CardTitle>
                <CardDescription>{UI.unmatchedDesc}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {groups.slice(0, 100).map(g => (
                  <div key={g[0].key} className="flex flex-wrap items-center gap-2 border-b pb-2 text-sm last:border-0">
                    <div className="min-w-[240px] flex-1">
                      <div className="font-medium">{g[0].name}</div>
                      <div className="text-xs text-muted-foreground">
                        {g.length}× ·{' '}
                        {g
                          .map(u => u.invoiceNumber)
                          .filter(Boolean)
                          .slice(0, 3)
                          .join(', ')}
                        {g[0].sku && ` · ${g[0].sku}`}
                      </div>
                    </div>
                    <select
                      className="h-9 max-w-xs rounded-md border bg-background px-2 text-sm"
                      defaultValue=""
                      onChange={e => e.target.value && pair(g[0], e.target.value)}
                    >
                      <option value="">{UI.pickItem}</option>
                      {data.items.map(i => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="ghost" onClick={() => g.forEach(skip)}>
                      {UI.notStock}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          {data.report.items.length > 0 && (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{UI.colItem}</TableHead>
                    <TableHead className="text-right">{UI.colSold}</TableHead>
                    <TableHead className="text-right">{UI.colCogs}</TableHead>
                    <TableHead className="text-right">{UI.colStock}</TableHead>
                    <TableHead className="text-right">{UI.colValue}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.report.items.slice(0, 500).map(i => (
                    <TableRow key={i.id}>
                      <TableCell>{i.name}</TableCell>
                      <TableCell className="text-right">
                        {i.soldQty} {i.unit}
                      </TableCell>
                      <TableCell className="text-right">{money(i.cogs)}</TableCell>
                      <TableCell className={`text-right ${i.stock < 0 ? 'text-red-700' : ''}`}>
                        {i.stock} {i.unit}
                      </TableCell>
                      <TableCell className="text-right">{money(i.value)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// Raport dla księgowej

interface Report {
  orders: { count: number; total: number; withInvoice: number; withoutInvoice: number; withoutInvoiceTotal: number }
  providers: {
    provider: string
    name: string
    payments: number
    paymentsCount: number
    paymentsWithoutInvoice: number
    refunds: number
    fees: number
    payouts: number
    payoutsCount: number
    payoutsOnStatement: number
  }[]
  fifo: { cogs: number; stockValue: number } | null
  checks: { level: 'warn' | 'info'; text: string }[]
}

function ReportTab({ companyId }: { companyId: string }) {
  const d = new Date()
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  const [month, setMonth] = useState(`${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`)
  const [r, setR] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setR(null)
    setError(null)
    api<{ report: Report }>(`/api/ecommerce/report?companyId=${companyId}&month=${month}`)
      .then(x => setR(x.report))
      .catch(e => setError((e as Error).message))
  }, [companyId, month])

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">{UI.reportIntro}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <Label className="text-xs">{UI.month}</Label>
          <Input
            aria-label={UI.month}
            type="month"
            value={month}
            onChange={e => setMonth(e.target.value)}
            className="h-9 w-44"
          />
        </div>
        <Button variant="outline" asChild>
          <a href={`/api/ecommerce/report?companyId=${companyId}&month=${month}&format=csv`}>
            <Download className="mr-2 h-4 w-4" />
            {UI.download}
          </a>
        </Button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!r && !error && <p className="text-sm text-muted-foreground">{UI.loading}</p>}
      {r && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label={`${UI.rOrders} (${r.orders.count})`} value={money(r.orders.total)} />
            <Stat label={UI.rWithInvoice} value={String(r.orders.withInvoice)} />
            <Stat label={UI.rWithout} value={`${r.orders.withoutInvoice} · ${money(r.orders.withoutInvoiceTotal)}`} />
            <Stat label={UI.cogs} value={r.fifo ? money(r.fifo.cogs) : '–'} />
          </div>
          {r.providers.length > 0 && (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{UI.rProvider}</TableHead>
                    <TableHead className="text-right">{UI.rPayments}</TableHead>
                    <TableHead className="text-right">{UI.rRefunds}</TableHead>
                    <TableHead className="text-right">{UI.rFees}</TableHead>
                    <TableHead className="text-right">{UI.rPayouts}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.providers.map(p => (
                    <TableRow key={p.provider}>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell className="text-right">
                        {money(p.payments)}
                        <div className="text-xs text-muted-foreground">
                          {p.paymentsCount}
                          {p.paymentsWithoutInvoice ? ` · ${UI.noInvoiceOp}: ${p.paymentsWithoutInvoice}` : ''}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">{money(p.refunds)}</TableCell>
                      <TableCell className="text-right">{money(p.fees)}</TableCell>
                      <TableCell className="text-right">
                        {money(p.payouts)}
                        <div className="text-xs text-muted-foreground">
                          {UI.rOnStatement}: {p.payoutsOnStatement}/{p.payoutsCount}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {r.fifo && <Stat label={UI.stockValue} value={money(r.fifo.stockValue)} />}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{UI.checks}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {!r.checks.length && (
                <p className="text-emerald-700">
                  <CheckCircle2 className="mr-1 inline h-4 w-4" />
                  {UI.allOk}
                </p>
              )}
              {r.checks.map((c, i) => (
                <p key={i} className={c.level === 'warn' ? 'text-amber-800' : 'text-muted-foreground'}>
                  {c.level === 'warn' && <AlertTriangle className="mr-1 inline h-4 w-4" />}
                  {c.text}
                </p>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

// Połączenia

function ConnectionsTab({ companyId, onSynced }: { companyId: string; onSynced: () => void }) {
  const [conns, setConns] = useState<Conn[] | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [promToken, setPromToken] = useState('')
  const [rzLogin, setRzLogin] = useState('')
  const [rzPassword, setRzPassword] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await api<{ can_manage: boolean; connections: Conn[] }>(
        `/api/ecommerce/connections?companyId=${companyId}`,
      )
      setConns(d.connections)
      setCanManage(d.can_manage)
    } catch (e) {
      setConns([])
      setError((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const call = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key)
    try {
      await fn()
      if (ok) toast.success(ok)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const prom = (conns ?? []).filter(c => c.platform === 'prom')
  const rozetka = (conns ?? []).filter(c => c.platform === 'rozetka')
  const paypal = (conns ?? []).filter(c => c.platform === 'paypal')

  const connRow = (c: Conn) => (
    <div key={c.id} className="space-y-3 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium">{c.account_name}</span>{' '}
          {c.sandbox && <Badge variant="outline">{UI.sandbox}</Badge>}
          <div className="text-xs text-muted-foreground">
            {UI.lastSync}: {c.last_sync_at ? new Date(c.last_sync_at).toLocaleString(UI.locale) : UI.never}
          </div>
          {c.last_error && (
            <div className={`text-xs ${c.partial ? 'text-amber-700' : 'text-red-600'}`}>{c.last_error}</div>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!!busy}
            onClick={() =>
              call(c.id, async () => {
                const r = await api<{ orders: number; ops: number }>('/api/ecommerce/sync', {
                  method: 'POST',
                  body: JSON.stringify({ companyId, connectionId: c.id }),
                })
                toast.success(UI.synced(r.orders, r.ops))
                onSynced()
              })
            }
          >
            {busy === c.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {UI.syncOne}
          </Button>
          {canManage && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={() =>
                window.confirm(UI.disconnectConfirm) &&
                call(`d${c.id}`, () =>
                  api(`/api/ecommerce/connections?companyId=${companyId}&id=${c.id}`, { method: 'DELETE' }),
                )
              }
            >
              {UI.disconnect}
            </Button>
          )}
        </div>
      </div>
      {canManage && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={e => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            call(
              `s${c.id}`,
              () =>
                api('/api/ecommerce/connections', {
                  method: 'PATCH',
                  body: JSON.stringify({
                    companyId,
                    id: c.id,
                    settings: { vat_rate: f.get('vat_rate'), invoice_for: f.get('invoice_for') },
                    ...(f.get('sync_from') !== (c.sync_from ?? '') ? { sync_from: f.get('sync_from') || null } : {}),
                  }),
                }),
              UI.saved,
            )
          }}
        >
          {(c.platform === 'prom' || c.platform === 'rozetka') && (
            <>
              <div>
                <Label className="text-xs">{UI.vatRate}</Label>
                <select
                  aria-label={UI.vatRate}
                  name="vat_rate"
                  defaultValue={c.settings.vat_rate}
                  className="h-9 rounded-md border bg-background px-2"
                >
                  {VAT_RATES.map(v => (
                    <option key={v} value={v}>
                      {v === 'zw' ? 'zw' : `${v}%`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">{UI.invoiceFor}</Label>
                <select
                  aria-label={UI.invoiceFor}
                  name="invoice_for"
                  defaultValue={c.settings.invoice_for}
                  className="h-9 rounded-md border bg-background px-2"
                >
                  <option value="all">{UI.invoiceForAll}</option>
                  <option value="required">{UI.invoiceForRequired}</option>
                </select>
              </div>
            </>
          )}
          <div>
            <Label className="text-xs">{UI.syncFrom}</Label>
            <Input
              aria-label={UI.syncFrom}
              name="sync_from"
              type="date"
              defaultValue={c.sync_from ?? ''}
              className="h-9 w-40"
            />
          </div>
          <Button size="sm" type="submit" variant="outline" disabled={!!busy}>
            {UI.save}
          </Button>
        </form>
      )}
    </div>
  )

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!canManage && conns && <p className="text-sm text-muted-foreground">{UI.onlyAdmin}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{UI.promCard}</CardTitle>
            <CardDescription>{UI.promDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {prom.map(connRow)}
            {canManage && (
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">{UI.promToken}</Label>
                  <Input
                    aria-label={UI.promToken}
                    value={promToken}
                    onChange={e => setPromToken(e.target.value)}
                    type="password"
                    autoComplete="off"
                  />
                </div>
                <Button
                  disabled={!!busy || !promToken}
                  onClick={() =>
                    call(
                      'prom',
                      async () => {
                        await api('/api/ecommerce/connections', {
                          method: 'POST',
                          body: JSON.stringify({ companyId, platform: 'prom', token: promToken }),
                        })
                        setPromToken('')
                      },
                      UI.connected,
                    )
                  }
                >
                  {busy === 'prom' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {UI.promSave}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{UI.rozetkaCard}</CardTitle>
            <CardDescription>{UI.rozetkaDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {rozetka.map(connRow)}
            {canManage && (
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">{UI.rozetkaLogin}</Label>
                  <Input
                    aria-label={UI.rozetkaLogin}
                    value={rzLogin}
                    onChange={e => setRzLogin(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <Label className="text-xs">{UI.rozetkaPassword}</Label>
                  <Input
                    aria-label={UI.rozetkaPassword}
                    value={rzPassword}
                    onChange={e => setRzPassword(e.target.value)}
                    type="password"
                    autoComplete="new-password"
                  />
                </div>
                <Button
                  disabled={!!busy || !rzLogin || !rzPassword}
                  onClick={() =>
                    call(
                      'rozetka',
                      async () => {
                        await api('/api/ecommerce/connections', {
                          method: 'POST',
                          body: JSON.stringify({
                            companyId,
                            platform: 'rozetka',
                            login: rzLogin,
                            password: rzPassword,
                          }),
                        })
                        setRzLogin('')
                        setRzPassword('')
                      },
                      UI.connected,
                    )
                  }
                >
                  {busy === 'rozetka' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {UI.rozetkaSave}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{UI.paypalCard}</CardTitle>
            <CardDescription>{UI.paypalDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {paypal.map(connRow)}
            {canManage && (
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">{UI.clientId}</Label>
                  <Input
                    aria-label={UI.clientId}
                    value={clientId}
                    onChange={e => setClientId(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <Label className="text-xs">{UI.secret}</Label>
                  <Input
                    aria-label={UI.secret}
                    value={secret}
                    onChange={e => setSecret(e.target.value)}
                    type="password"
                    autoComplete="new-password"
                  />
                </div>
                <Button
                  disabled={!!busy || !clientId || !secret}
                  onClick={() =>
                    call(
                      'paypal',
                      async () => {
                        await api('/api/ecommerce/connections', {
                          method: 'POST',
                          body: JSON.stringify({ companyId, platform: 'paypal', client_id: clientId, secret }),
                        })
                        setClientId('')
                        setSecret('')
                      },
                      UI.connected,
                    )
                  }
                >
                  {UI.paypalSave}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{UI.fileCard}</CardTitle>
            <CardDescription>{UI.fileDesc}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    </div>
  )
}
