'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileText, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { COUNTRY, fmtDate, money } from '@/lib/przechowalnia/country'
import { matchesQuery, todayLocal } from '@/lib/przechowalnia/core'
import { Field, MigrationNotice, Page, Stat, TiresHeader, selectCls } from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'

interface ChargeRow {
  id: string
  customer_id: string
  customer_name: string
  set_id: string | null
  description: string
  amount: number
  vat_rate: string
  due_date: string | null
  status: 'unpaid' | 'paid' | 'cancelled'
  paid_at: string | null
  payment_method: string | null
  invoice_id: string | null
  invoice_number: string | null
}

const FILTERS = ['unpaid', 'overdue', 'paid', 'all'] as const

/** Rozliczenia: opłaty za przechowywanie i usługi, płatności, zaległości i faktura w MiSK z zaznaczonych opłat. */
export default function ChargesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const { data: ov } = useOverview(companyId)
  const [rows, setRows] = useState<ChargeRow[] | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('unpaid')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [nf, setNf] = useState({
    customer_id: '',
    description: '',
    amount: '',
    vat_rate: COUNTRY.defaultVat,
    due_date: todayLocal(),
  })
  const today = todayLocal()

  const load = useCallback(() => {
    if (!companyId) return
    api<{ charges: ChargeRow[] }>(`/api/przechowalnia/charges?company_id=${companyId}`)
      .then(r => setRows(r.charges))
      .catch(e =>
        (e as Error & { data?: { needsMigration?: boolean } }).data?.needsMigration
          ? setNeedsMigration(true)
          : toast.error((e as Error).message),
      )
  }, [companyId])
  useEffect(load, [load])

  const shown = useMemo(
    () =>
      (rows ?? []).filter(r => {
        if (filter === 'unpaid' && r.status !== 'unpaid') return false
        if (filter === 'overdue' && !(r.status === 'unpaid' && r.due_date && r.due_date < today)) return false
        if (filter === 'paid' && r.status !== 'paid') return false
        return matchesQuery([r.customer_name, r.description, r.invoice_number], q)
      }),
    [rows, filter, q, today],
  )
  const totals = useMemo(() => {
    const r = rows ?? []
    return {
      unpaid: r.filter(x => x.status === 'unpaid').reduce((a, x) => a + Number(x.amount), 0),
      overdue: r
        .filter(x => x.status === 'unpaid' && x.due_date && x.due_date < today)
        .reduce((a, x) => a + Number(x.amount), 0),
      paidYear: r
        .filter(x => x.status === 'paid' && x.paid_at?.startsWith(today.slice(0, 4)))
        .reduce((a, x) => a + Number(x.amount), 0),
    }
  }, [rows, today])

  const pickedRows = (rows ?? []).filter(r => picked.has(r.id))
  const block = !pickedRows.length
    ? null
    : new Set(pickedRows.map(r => r.customer_id)).size > 1
      ? T.charges.oneCustomer
      : pickedRows.some(r => r.invoice_id)
        ? T.charges.alreadyInvoiced
        : null

  const patch = async (id: string, body: Record<string, unknown>) => {
    try {
      await api(`/api/przechowalnia/charges/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const addCharge = async () => {
    try {
      await api('/api/przechowalnia/charges', {
        method: 'POST',
        body: JSON.stringify({ ...nf, company_id: companyId }),
      })
      setAdding(false)
      setNf(p => ({ ...p, description: '', amount: '' }))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <TiresHeader
        title={T.charges.title}
        subtitle={T.charges.subtitle}
        actions={
          <Button variant="outline" onClick={() => setAdding(a => !a)}>
            <Plus className="mr-1.5 h-4 w-4" /> {T.charges.add}
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={T.charges.totalUnpaid} value={money(totals.unpaid)} />
        <Stat label={T.panel.overdue} value={money(totals.overdue)} danger={totals.overdue > 0} />
        <Stat label={T.charges.totalPaidYear} value={money(totals.paidYear)} />
      </div>
      {adding && ov && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">{T.charges.add}</CardTitle>
          </CardHeader>
          <CardContent className="grid items-end gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <Field label={T.sets.customer}>
                <select
                  className={selectCls}
                  value={nf.customer_id}
                  onChange={e => setNf(p => ({ ...p, customer_id: e.target.value }))}
                >
                  <option value="">{T.form.pickCustomer}</option>
                  {ov.customers
                    .filter(c => !c.archived)
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={T.charges.description}>
                <Input value={nf.description} onChange={e => setNf(p => ({ ...p, description: e.target.value }))} />
              </Field>
            </div>
            <Field label={T.charges.amount}>
              <Input
                inputMode="decimal"
                value={nf.amount}
                onChange={e => setNf(p => ({ ...p, amount: e.target.value }))}
              />
            </Field>
            <Field label={T.charges.vat}>
              <select
                className={selectCls}
                value={nf.vat_rate}
                onChange={e => setNf(p => ({ ...p, vat_rate: e.target.value }))}
              >
                {COUNTRY.vatRates.map(v => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.charges.due}>
              <Input type="date" value={nf.due_date} onChange={e => setNf(p => ({ ...p, due_date: e.target.value }))} />
            </Field>
            <Button onClick={addCharge} disabled={!nf.customer_id || !nf.amount || !nf.description}>
              {T.save}
            </Button>
          </CardContent>
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(f => (
          <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>
            {
              {
                unpaid: T.charges.filterUnpaid,
                overdue: T.charges.filterOverdue,
                paid: T.charges.filterPaid,
                all: T.charges.filterAll,
              }[f]
            }
          </Button>
        ))}
        <Input
          className="ml-auto w-full sm:w-72"
          placeholder={T.searchPlaceholder}
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>
      {picked.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
          <span>{T.charges.selected(picked.size)}</span>
          <span className="font-medium">{money(pickedRows.reduce((a, r) => a + Number(r.amount), 0))}</span>
          <Button
            size="sm"
            disabled={!!block}
            onClick={() => router.push(`/invoices/new?przechowalnia=${[...picked].join(',')}`)}
          >
            <FileText className="mr-1.5 h-4 w-4" /> {T.charges.issueInvoice}
          </Button>
          {block && <span className="text-muted-foreground">{block}</span>}
        </div>
      )}
      {!rows ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>{T.sets.customer}</TableHead>
                  <TableHead>{T.charges.description}</TableHead>
                  <TableHead>{T.charges.due}</TableHead>
                  <TableHead className="text-right">{T.charges.amount}</TableHead>
                  <TableHead>{T.charges.status}</TableHead>
                  <TableHead>{T.charges.invoice}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => (
                  <TableRow key={r.id}>
                    <TableCell>
                      {r.status !== 'cancelled' && !r.invoice_id && (
                        <input
                          type="checkbox"
                          checked={picked.has(r.id)}
                          onChange={e =>
                            setPicked(p => {
                              const n = new Set(p)
                              if (e.target.checked) n.add(r.id)
                              else n.delete(r.id)
                              return n
                            })
                          }
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <Link className="hover:underline" href={`/przechowalnia/klienci/${r.customer_id}`}>
                        {r.customer_name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.set_id ? (
                        <Link className="hover:underline" href={`/przechowalnia/komplety/${r.set_id}`}>
                          {r.description}
                        </Link>
                      ) : (
                        r.description
                      )}
                    </TableCell>
                    <TableCell
                      className={`whitespace-nowrap text-sm ${r.status === 'unpaid' && r.due_date && r.due_date < today ? 'text-red-600' : ''}`}
                    >
                      {fmtDate(r.due_date)}
                    </TableCell>
                    <TableCell className="text-right font-medium">{money(r.amount)}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{T.chargeStatus[r.status]}</Badge>
                      {r.payment_method && (
                        <span className="block text-xs text-muted-foreground">
                          {T.charges.methods[r.payment_method] ?? r.payment_method}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.invoice_id ? (
                        <Link className="underline" href={`/invoices/sales/${r.invoice_id}`}>
                          {r.invoice_number ?? '…'}
                        </Link>
                      ) : (
                        ''
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {r.status === 'unpaid' && (
                        <select
                          className="h-8 rounded-md border bg-background px-1 text-xs"
                          value=""
                          onChange={e =>
                            e.target.value && patch(r.id, { status: 'paid', payment_method: e.target.value })
                          }
                        >
                          <option value="">{T.charges.markPaid}…</option>
                          {Object.entries(T.charges.methods).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      )}
                      {r.status === 'paid' && (
                        <Button size="sm" variant="ghost" onClick={() => patch(r.id, { status: 'unpaid' })}>
                          {T.charges.markUnpaid}
                        </Button>
                      )}
                      {r.status === 'unpaid' && !r.invoice_id && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-600"
                          onClick={() =>
                            window.confirm(T.charges.cancelCharge + '?') && patch(r.id, { status: 'cancelled' })
                          }
                        >
                          {T.charges.cancelCharge}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{T.charges.empty}</p>}
          </CardContent>
        </Card>
      )}
    </Page>
  )
}
