'use client'

import { AUTO_NOTE } from '@/lib/bank/prepaid-core'
import { detectUaTaxId } from '@/lib/country/ua/ids'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, PiggyBank, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'

/**
 * Konta przedpłatowe u dostawców (np. Orlen): zasilenie konta przelewem, a kolejne faktury od dostawcy
 * schodzą z salda. Panel na zakładce „Przedpłaty” w Wyciągach bankowych i okno „Przedpłata u dostawcy…”.
 */

export interface PrepaidSummary {
  id: string
  seller_nip: string | null
  seller_name: string
  title_hint: string | null
  auto_settle: boolean
  active: boolean
  currency: string
  topped_up: number
  settled: number
  balance: number
  top_ups: { id: string; booking_date: string; amount: number; used: number; title: string | null }[]
  invoices: {
    invoice_id: string
    number: string | null
    issue_date: string | null
    amount: number
    gross: number
    tx_id: string | null
  }[]
  open_invoices: { id: string; number: string | null; issue_date: string | null; remaining: number }[]
  start_date?: string | null
  note?: string | null
  closed_at_start?: { count: number; amount: number }
}

/** „Liczymy od”: data startu przedpłat; „Zacznij od tej daty” zamyka starsze faktury i liczy saldo od zera. */
function StartFrom({ a, busy, onSave }: { a: PrepaidSummary; busy: boolean; onSave: (date: string) => void }) {
  const [date, setDate] = useState(a.start_date ?? '')
  const [ask, setAsk] = useState(false)
  useEffect(() => setDate(a.start_date ?? ''), [a.start_date])
  const n = a.closed_at_start?.count ?? 0
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Label htmlFor={`pp-start-${a.id}`} className="font-normal">
        Рахуємо від
      </Label>
      <Input
        id={`pp-start-${a.id}`}
        type="date"
        className="h-8 w-40"
        value={date}
        onChange={e => setDate(e.target.value)}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={busy || !date || date === a.start_date}
        onClick={() => setAsk(true)}
      >
        Почати з цієї дати
      </Button>
      {n > 0 && (
        <span className="text-muted-foreground">
          Закрито під час старту: {n} {n === 1 ? 'рахунок' : n < 5 ? 'рахунки' : 'рахунків'} (
          {money(a.closed_at_start!.amount, a.currency)})
        </span>
      )}
      <Dialog open={ask} onOpenChange={setAsk}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Почати з {date}</DialogTitle>
            <DialogDescription>{`Рахунки від ${a.seller_name}, виписані до цієї дати, буде закрито як оплачені раніше (вони не висітимуть як «до оплати»). Баланс рахується з нуля: лише поповнення від цієї дати, і рахунки від цієї дати списуються з них по черзі. Попередні зарахування з передоплати цього постачальника буде перераховано заново.`}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsk(false)}>
              Скасувати
            </Button>
            <Button
              onClick={() => {
                setAsk(false)
                onSave(date)
              }}
            >
              Почати з цієї дати
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const money = (v: number, c = 'UAH') =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
/** Nazwa ukraińskiego kodu dostawcy po długości: ЄДРПОУ (8), РНОКПП (10), ІПН (12). */
const codeLabel = (v: string) =>
  ({ edrpou: 'ЄДРПОУ', rnokpp: 'РНОКПП', ipn: 'ІПН' })[detectUaTaxId(v)?.kind ?? 'edrpou']

const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

export function settledToast(r: { settled?: number; amount?: number }, what = 'Поповнення передоплати збережено.') {
  if (r.settled) toast.success(`${what} З балансу зараховано рахунків: ${r.settled} (${money(r.amount ?? 0)}).`)
  else toast.success(`${what} Рахунки цього постачальника списуватимуться з балансу, коли надійдуть.`)
}

export function PrepaidPanel({ companyId, onChanged }: { companyId: string; onChanged?: () => void }) {
  const [rows, setRows] = useState<PrepaidSummary[] | null>(null)
  const [migration, setMigration] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ accounts: PrepaidSummary[]; migration?: string }>(
        `/api/invoicing/bank/prepaid?company_id=${companyId}`,
      )
      setRows(r.accounts)
      setMigration(r.migration ?? null)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const post = async (
    key: string,
    body: Record<string, unknown>,
    done?: (r: { settled?: number; amount?: number }) => void,
  ) => {
    setBusy(key)
    try {
      const r = await api<{ settled?: number; amount?: number }>('/api/invoicing/bank/prepaid', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...body }),
      })
      done?.(r)
      await load()
      onChanged?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (rows === null)
    return (
      <div className="flex justify-center p-4">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Передоплата у постачальника – це гроші, внесені наперед (напр. ОККО, WOG і паливні картки, Київстар, реклама
        Google). Платіж, що поповнює баланс, є передоплатою, а наступні рахунки цього постачальника списуються з
        балансу: повністю або частково, коли баланс закінчується. В обліку це оплата цих рахунків. Щоб додати
        передоплату, біля витрати у виписці натисніть «Передоплата постачальнику…». Платіж із призначенням на кшталт
        «поповнення рахунку» постачальнику, від якого є рахунки на закупівлю, створює передоплату сам. «Рахуємо від» –
        день старту: старіші рахунки закриваються, а баланс рахується з нуля.
      </p>
      {migration && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          {migration}
        </p>
      )}
      {rows.length === 0 && !migration && (
        <p className="text-sm text-muted-foreground">У вас ще немає передоплат у постачальників.</p>
      )}
      {rows.map(a => (
        <Card key={a.id} className={a.active ? '' : 'opacity-60'}>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <PiggyBank className="h-4 w-4 text-muted-foreground" />
              <span className="font-semibold">{a.seller_name}</span>
              {a.seller_nip && (
                <span className="text-xs text-muted-foreground">
                  {codeLabel(a.seller_nip)} {a.seller_nip}
                </span>
              )}
              {!a.active && <Badge variant="outline">вимкнено</Badge>}
              {a.note?.startsWith(AUTO_NOTE) && (
                <Badge variant="secondary" title={a.note}>
                  розпізнано автоматично
                </Badge>
              )}
              <span className="ml-auto text-sm">
                Баланс:{' '}
                <span
                  className={`font-semibold tabular-nums ${a.balance < 0.005 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}
                >
                  {money(a.balance, a.currency)}
                </span>
              </span>
            </div>
            <div className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-3">
              <span>
                Поповнення: {money(a.topped_up, a.currency)} ({a.top_ups.length})
              </span>
              <span>
                Зараховані рахунки: {money(a.settled, a.currency)} ({a.invoices.length})
              </span>
              {a.open_invoices.length > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  Очікує на зарахування:{' '}
                  {money(
                    a.open_invoices.reduce((s, i) => s + i.remaining, 0),
                    a.currency,
                  )}{' '}
                  ({a.open_invoices.length})
                </span>
              )}
            </div>
            <StartFrom
              a={a}
              busy={busy === a.id}
              onSave={d =>
                post(a.id, { action: 'update', id: a.id, start_date: d }, r => settledToast(r, `Рахуємо від ${d}.`))
              }
            />
            {a.invoices.length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs">
                {a.invoices.slice(0, 12).map((i, k) => (
                  <Link
                    key={k}
                    href={`/ksef/${i.invoice_id}?from=invoices&back=%2Finvoices%2Fbank%3Ffilter%3Dprepaid`}
                    className="rounded bg-muted px-2 py-0.5 hover:underline"
                  >
                    {i.number ?? 'рахунок'} ({i.issue_date ?? '—'}): {money(i.amount, a.currency)}
                    {i.amount < i.gross - 0.005 ? ` з ${money(i.gross, a.currency)}` : ''}
                  </Link>
                ))}
                {a.invoices.length > 12 && <span className="text-muted-foreground">і ще {a.invoices.length - 12}</span>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={a.auto_settle}
                  disabled={busy === a.id}
                  onCheckedChange={v => post(a.id, { action: 'update', id: a.id, auto_settle: v })}
                />
                Зараховувати рахунки автоматично
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={a.active}
                  disabled={busy === a.id}
                  onCheckedChange={v => post(a.id, { action: 'update', id: a.id, active: v })}
                />
                Передоплата активна
              </label>
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                disabled={busy === a.id || a.balance < 0.005}
                onClick={() => post(a.id, { action: 'settle', id: a.id }, r => settledToast(r, 'Рахунки перевірено.'))}
              >
                {busy === a.id ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1 h-4 w-4" />
                )}{' '}
                Зарахувати рахунки з балансу
              </Button>
              {a.top_ups.length === 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === a.id}
                  onClick={() =>
                    post(a.id, { action: 'delete', id: a.id }, () => toast.success('Передоплату видалено'))
                  }
                  title="Видалити передоплату без поповнень"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

interface DialogTx {
  id: string
  amount: number
  currency: string
  booking_date: string
  counterparty_name: string | null
  title: string | null
}

/** Okno „Przedpłata u dostawcy…”: ten wydatek to zasilenie konta przedpłatowego (istniejącego albo nowego). */
export function PrepaidDialog({
  companyId,
  tx,
  onClose,
  onDone,
}: {
  companyId: string
  tx: DialogTx
  onClose: () => void
  onDone: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [accounts, setAccounts] = useState<PrepaidSummary[]>([])
  const [sellers, setSellers] = useState<{ seller_name: string | null; seller_nip: string | null }[]>([])
  const [choice, setChoice] = useState<string>('new')
  const [name, setName] = useState('')
  const [nip, setNip] = useState('')
  const [hint, setHint] = useState('')
  const [auto, setAuto] = useState(true)
  const [saving, setSaving] = useState(false)
  const [migration, setMigration] = useState<string | null>(null)

  useEffect(() => {
    let off = false
    api<{
      accounts: PrepaidSummary[]
      sellers?: { seller_name: string | null; seller_nip: string | null }[]
      guess?: { seller_name: string | null; seller_nip: string | null } | null
      migration?: string
    }>(`/api/invoicing/bank/prepaid?company_id=${companyId}&tx_id=${tx.id}`)
      .then(r => {
        if (off) return
        const active = r.accounts.filter(a => a.active)
        setAccounts(active)
        setSellers(r.sellers ?? [])
        setMigration(r.migration ?? null)
        const byGuess = r.guess?.seller_nip ? active.find(a => a.seller_nip === r.guess!.seller_nip) : undefined
        if (byGuess) setChoice(byGuess.id)
        else if (r.guess) {
          setName(r.guess.seller_name ?? '')
          setNip(r.guess.seller_nip ?? '')
        } else setName(tx.counterparty_name ?? '')
      })
      .catch(e => toast.error((e as Error).message))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [companyId, tx.id, tx.counterparty_name])

  const pickSeller = (v: string) => {
    const s = sellers.find(x => x.seller_nip === v)
    if (s) {
      setName(s.seller_name ?? '')
      setNip(s.seller_nip ?? '')
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      const r =
        choice === 'new'
          ? await api<{ settled?: number; amount?: number }>('/api/invoicing/bank/prepaid', {
              method: 'POST',
              body: JSON.stringify({
                company_id: companyId,
                action: 'create',
                tx_id: tx.id,
                seller_name: name,
                seller_nip: nip || null,
                title_hint: hint || null,
                auto_settle: auto,
              }),
            })
          : await api<{ settled?: number; amount?: number }>(`/api/invoicing/bank/transactions/${tx.id}`, {
              method: 'POST',
              body: JSON.stringify({ action: 'prepaid', account_id: choice }),
            })
      settledToast(r)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Передоплата постачальнику</DialogTitle>
          <DialogDescription>
            {money(Math.abs(tx.amount), tx.currency)} від {tx.booking_date} – це поповнення передоплати у постачальника
            (напр. ОККО, WOG, Київстар). Його рахунки списуватимуться з цього балансу і в обліку вважатимуться
            оплаченими.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center p-4">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : migration ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">{migration}</p>
        ) : (
          <div className="space-y-3">
            {accounts.length > 0 && (
              <div className="space-y-1">
                <Label>Передоплата</Label>
                <select
                  aria-label="Передоплата"
                  className={selectCls}
                  value={choice}
                  onChange={e => setChoice(e.target.value)}
                >
                  {accounts.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.seller_name} (баланс {money(a.balance, a.currency)})
                    </option>
                  ))}
                  <option value="new">Нова передоплата…</option>
                </select>
              </div>
            )}
            {choice === 'new' && (
              <>
                {sellers.length > 0 && (
                  <div className="space-y-1">
                    <Label>Постачальник із вхідних рахунків</Label>
                    <select
                      aria-label="Dostawca z faktur zakupowych"
                      className={selectCls}
                      value={sellers.some(s => s.seller_nip === nip) ? nip : ''}
                      onChange={e => pickSeller(e.target.value)}
                    >
                      <option value="">Виберіть або введіть нижче…</option>
                      {sellers.map(s => (
                        <option key={s.seller_nip ?? s.seller_name ?? ''} value={s.seller_nip ?? ''}>
                          {s.seller_name} ({s.seller_nip})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="pp-name">Назва постачальника</Label>
                    <Input id="pp-name" value={name} onChange={e => setName(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pp-nip">ЄДРПОУ / РНОКПП постачальника</Label>
                    <Input
                      id="pp-nip"
                      value={nip}
                      onChange={e => setNip(e.target.value)}
                      placeholder="8 або 10 цифр – за ним розпізнаємо рахунки"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pp-hint">Слова в призначенні платежу (необов’язково)</Label>
                  <Input
                    id="pp-hint"
                    value={hint}
                    onChange={e => setHint(e.target.value)}
                    placeholder="напр. номер особового рахунку, картки або договору"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={auto} onCheckedChange={setAuto} /> Автоматично зараховувати рахунки цього
                  постачальника з балансу
                </label>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              Наступні платежі на той самий рахунок або цьому постачальнику розпізнаємо як поповнення автоматично.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Скасувати
          </Button>
          <Button onClick={save} disabled={saving || loading || !!migration || (choice === 'new' && !name.trim())}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Зберегти поповнення
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
