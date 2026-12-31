'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/components/invoicing/api'
import { JpkReconcileCard } from '@/components/invoicing/jpk-reconcile-card'
import { InfoTip } from '@/components/personal/info-tip'
import { useApp } from '@/lib/context'
import type { PurchaseReconciliation } from '@/lib/jpk/reconcile'
import type { VatRegister, VatRow } from '@/lib/jpk/vat-register'

/**
 * Реєстр ПДВ (MiSK Україна): продажі та покупки за місяць, податкове зобов’язання і кредит у гривні.
 * Польського файлу JPK_V7 тут немає. Поля K_xx – внутрішні ключі реєстру (lib/jpk/vat-register.ts).
 */
const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]
const uah = (v: number) => (v ?? 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

const SALE_COLS: [string, string][] = [
  ['K_19', 'База 20%'],
  ['K_20', 'ПДВ 20%'],
  ['K_17', 'База 14%'],
  ['K_18', 'ПДВ 14%'],
  ['K_15', 'База 7%'],
  ['K_16', 'ПДВ 7%'],
  ['K_13', '0%'],
  ['K_21', '0% (поставка в ЄС)'],
  ['K_22', '0% (експорт)'],
  ['K_10', 'Без ПДВ'],
  ['K_11', 'Поза Україною'],
]
const PURCHASE_COLS: [string, string][] = [
  ['K_40', 'База, основні засоби'],
  ['K_41', 'ПДВ, основні засоби'],
  ['K_42', 'База, інші'],
  ['K_43', 'ПДВ, інші'],
]

function defaultPeriod() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

export default function VatRegisterPage() {
  const { activeCompany } = useApp()
  const [period, setPeriod] = useState(defaultPeriod)
  const [reg, setReg] = useState<VatRegister | null>(null)
  const [reconcile, setReconcile] = useState<PurchaseReconciliation | null>(null)
  const [loading, setLoading] = useState(false)
  const cid = activeCompany?.id

  const loadRegister = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      const r = await api<{ register: VatRegister; reconcile: PurchaseReconciliation | null }>(
        `/api/invoicing/jpk/register?company_id=${cid}&year=${period.year}&month=${period.month}`,
      )
      setReg(r.register)
      setReconcile(r.reconcile ?? null)
    } catch (e) {
      toast.error((e as Error).message)
      setReg(null)
      setReconcile(null)
    } finally {
      setLoading(false)
    }
  }, [cid, period])

  useEffect(() => {
    loadRegister()
  }, [loadRegister])

  const years = useMemo(() => {
    const y = new Date().getFullYear()
    return [y + 1, y, y - 1, y - 2]
  }, [])
  const csv = (kind: string) =>
    `/api/invoicing/jpk/register?company_id=${cid}&year=${period.year}&month=${period.month}&format=csv&kind=${kind}`
  const CsvButton = ({ kind }: { kind: string }) => (
    <Button variant="outline" size="sm" asChild>
      <a href={csv(kind)}>
        <Download className="mr-2 h-4 w-4" /> CSV
      </a>
    </Button>
  )

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Виберіть компанію.</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/invoices?tab=sales" aria-label="Назад до рахунків">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-semibold">
            Реєстр ПДВ{' '}
            <InfoTip icon="help" label="Що тут видно?">
              Продажі та проведені покупки за місяць із розбивкою за ставками 20%, 14%, 7%, 0% і без ПДВ. Декларацію з
              ПДВ і податкові накладні подавайте в Електронному кабінеті ДПС.
            </InfoTip>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Місяць"
            className={selectCls}
            value={period.month}
            onChange={e => setPeriod(p => ({ ...p, month: Number(e.target.value) }))}
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select
            aria-label="Рік"
            className={selectCls}
            value={period.year}
            onChange={e => setPeriod(p => ({ ...p, year: Number(e.target.value) }))}
          >
            {years.map(y => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {reg && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Summary label="Податкове зобов’язання" value={reg.taxDue} />
          <Summary label="Податковий кредит" value={reg.taxDeductible} />
          <Summary
            label={reg.taxDue >= reg.taxDeductible ? 'Різниця до сплати' : 'Від’ємне значення'}
            value={Math.abs(reg.taxDue - reg.taxDeductible)}
          />
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Податковий кредит рахуємо з проведених рахунків. Перед поданням декларації перевірте, чи постачальник
        зареєстрував податкову накладну в ЄРПН: програма цього ще не перевіряє.
      </p>
      {reg?.warnings.map(w => (
        <div
          key={w}
          className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" /> {w}
        </div>
      ))}

      {reg && cid && (
        <JpkReconcileCard
          companyId={cid}
          register={reg}
          reconcile={reconcile}
          monthLabel={`${MONTHS[period.month - 1]} ${period.year}`}
          onBooked={loadRegister}
        />
      )}

      <Tabs defaultValue="sales">
        <TabsList>
          <TabsTrigger value="sales">Продажі {reg ? `(${reg.sales.length})` : ''}</TabsTrigger>
          <TabsTrigger value="purchases">Покупки {reg ? `(${reg.purchases.length})` : ''}</TabsTrigger>
        </TabsList>

        <TabsContent value="sales" className="space-y-3">
          <div className="flex justify-end">
            <CsvButton kind="sales" />
          </div>
          <RegisterTable
            rows={reg?.sales ?? []}
            cols={SALE_COLS}
            totals={reg?.salesTotals ?? {}}
            loading={loading}
            dateLabel="Дата продажу"
          />
        </TabsContent>

        <TabsContent value="purchases" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Тут лише рахунки, проведені як витрати з датою проведення в цьому місяці. Непроведені показує картка вище.
            </p>
            <CsvButton kind="purchases" />
          </div>
          <RegisterTable
            rows={reg?.purchases ?? []}
            cols={PURCHASE_COLS}
            totals={reg?.purchaseTotals ?? {}}
            loading={loading}
            dateLabel="Дата отримання"
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="text-xl font-semibold tabular-nums">{uah(value)} ₴</div>
      </CardContent>
    </Card>
  )
}

function RegisterTable({
  rows,
  cols,
  totals,
  loading,
  dateLabel,
}: {
  rows: VatRow[]
  cols: [string, string][]
  totals: Record<string, number>
  loading: boolean
  dateLabel: string
}) {
  const used = cols.filter(([k]) => totals[k])
  const shown = used.length ? used : cols.slice(0, 2)
  if (loading)
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  if (!rows.length)
    return <p className="p-6 text-center text-sm text-muted-foreground">У цьому місяці немає записів.</p>
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>№</TableHead>
            <TableHead>Документ</TableHead>
            <TableHead>Дата виставлення</TableHead>
            <TableHead>{dateLabel}</TableHead>
            <TableHead>Контрагент</TableHead>
            {shown.map(([k, l]) => (
              <TableHead key={k} className="text-right">
                {l}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.source + r.id}>
              <TableCell>{r.lp}</TableCell>
              <TableCell>
                <div className="font-medium">
                  {r.source === 'app' ? (
                    <Link href={`/invoices/sales/${r.id}`} className="hover:underline">
                      {r.doc_number}
                    </Link>
                  ) : r.source === 'kasa' ? (
                    <Link href="/invoices?tab=sales#sprzedaz-z-kasy" className="hover:underline">
                      {r.doc_number}
                    </Link>
                  ) : (
                    r.doc_number
                  )}
                </div>
                {r.warnings.map(w => (
                  <div key={w} className="text-xs text-amber-700 dark:text-amber-300">
                    {w}
                  </div>
                ))}
              </TableCell>
              <TableCell className="whitespace-nowrap">{r.issue_date}</TableCell>
              <TableCell className="whitespace-nowrap">{r.other_date ?? '—'}</TableCell>
              <TableCell>
                <div>{r.counterparty_name}</div>
                <div className="text-xs text-muted-foreground">{r.counterparty_id}</div>
              </TableCell>
              {shown.map(([k]) => (
                <TableCell key={k} className="text-right tabular-nums">
                  {r.k[k] ? uah(r.k[k]) : ''}
                </TableCell>
              ))}
            </TableRow>
          ))}
          <TableRow className="font-semibold">
            <TableCell colSpan={5}>Разом</TableCell>
            {shown.map(([k]) => (
              <TableCell key={k} className="text-right tabular-nums">
                {uah(totals[k] ?? 0)}
              </TableCell>
            ))}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  )
}
