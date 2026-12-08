'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/components/invoicing/api'
import { AccountMoney } from '@/components/bank/account-money'
import { KIND_LABEL, prettyAccount, tailOf } from '@/lib/bank/accounts'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { BalanceCheckNote, KINDS, SOURCE_LABEL, money, selectCls, useBankOverview, type Account } from '@/components/bank/accounts-shared'

interface Tx {
  id: string
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  title: string | null
  status: 'new' | 'matched' | 'ignored'
  transfer_kind?: string | null
  payments?: { number?: string | null }[]
}

type TxFilter = 'all' | 'in' | 'out'

export default function BankAccountDetailsPage() {
  return (
    <Suspense>
      <AccountDetails />
    </Suspense>
  )
}

/** Szczegóły rachunku (klik w kafelek na Rachunkach firmy): historia operacji, wpływy i wydatki, nazwa robocza, rodzaj. */
function AccountDetails() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const sp = useSearchParams()
  const { data, error, load } = useBankOverview(cid)
  const a = data?.accounts.find(x => x.id === id) ?? null
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [txs, setTxs] = useState<Tx[] | null>(null)
  const [txFilter, setTxFilter] = useState<TxFilter>('all')
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (a) setName(a.name ?? '')
  }, [a?.id, a?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  // Wejście z komunikatu „Dodano nowy rachunek” — od razu pole nazwy
  useEffect(() => {
    if (a && sp.get('rename')) nameRef.current?.focus()
  }, [a?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!cid || !id) return
    let cancelled = false
    setTxs(null)
    api<{ transactions: Tx[] }>(`/api/invoicing/bank/transactions?company_id=${cid}&status=all&bank_account_id=${encodeURIComponent(id)}`)
      .then(r => !cancelled && setTxs(r.transactions.map(t => ({ ...t, amount: Number(t.amount) }))))
      .catch(() => !cancelled && setTxs([]))
    return () => {
      cancelled = true
    }
  }, [cid, id])

  const byId = useMemo(() => new Map((data?.accounts ?? []).map(x => [x.id, x])), [data])
  const label = (aid: string | null) => {
    const x = aid ? byId.get(aid) : undefined
    return x ? `${x.name || KIND_LABEL[x.kind]} ${tailOf(x.account_number)}` : 'rachunek spoza listy'
  }
  const flows = (data?.flows ?? []).filter(f => f.from_account_id === id || f.to_account_id === id)
  const shownTx = (txs ?? []).filter(t => txFilter === 'all' || (txFilter === 'in' ? t.amount > 0 : t.amount < 0))

  const patch = async (acc: Account, body: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      await api(`/api/invoicing/bank-accounts/${acc.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const reject = async (acc: Account) => {
    await patch(acc, { status: 'rejected' }, `Usunięto rachunek ${tailOf(acc.account_number)} z listy`)
    toast('Przelewy na ten rachunek nie są już traktowane jako własne', {
      description: 'Przywrócisz go w Ustawienia → Integracje → Rachunki bankowe → „Usunięte rachunki”.',
      duration: 20000,
      action: { label: 'Cofnij', onClick: () => patch(acc, { status: 'active' }, 'Przywrócono rachunek wraz z przelewami własnymi') },
    })
    router.push('/invoices/bank/accounts')
  }

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  const back = (
    <Link href="/invoices/bank/accounts" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Rachunki firmy
    </Link>
  )

  if (error) return <div className="space-y-4 p-4 md:p-6">{back}<p className="text-sm text-destructive">{error}</p></div>
  if (!data) return <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
  if (!a) return <div className="space-y-4 p-4 md:p-6">{back}<p className="text-sm text-muted-foreground">Nie znaleziono tego rachunku w tej firmie.</p></div>

  const nameChanged = name !== (a.name ?? '')
  const s = a.stats

  return (
    <div className="space-y-6 p-4 md:p-6">
      <BankPageTabs />
      {back}

      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold">{a.name || KIND_LABEL[a.kind]}</h1>
          <div className="flex items-center gap-1.5 font-mono text-sm tabular-nums break-all">
            {prettyAccount(a.account_number)}
            {a.check.valid && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Numer poprawny (suma kontrolna)" />}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{a.bank_name || a.check.bank || 'bank nierozpoznany'} · {a.currency}</span>
            <Badge variant={a.kind === 'main' ? 'default' : 'secondary'}>{KIND_LABEL[a.kind]}</Badge>
            <Badge variant="outline">{SOURCE_LABEL[a.source]}</Badge>
            {!a.check.valid && (
              <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" /> {a.check.problem}
              </span>
            )}
          </div>
        </div>
        {a.balance_check && (
          <div className="ml-auto text-right">
            <div className="text-xs text-muted-foreground">Saldo w banku</div>
            <div className="text-2xl font-semibold tabular-nums">{money(a.balance_check.bank, a.balance_check.currency)}</div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {s.count > 0 && (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/invoices/bank?account=${a.id}&filter=all`}>Rozliczaj z fakturami w Wyciągach</Link>
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
          <CardTitle className="text-base">Wpływy i wydatki</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <AccountMoney kind={a.kind} currency={a.currency} stats={s} />
          {a.balance_check && <BalanceCheckNote c={a.balance_check} />}
          {!s.count && (
            <p className="text-xs text-muted-foreground">
              {a.source === 'detected' ? 'Brak wyciągu z tego rachunku. Widzimy go tylko jako drugą stronę przelewów.' : 'Brak operacji z wyciągów.'}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
          <CardTitle className="text-base">Historia rachunku</CardTitle>
          <div className="flex gap-1.5" role="group" aria-label="Rodzaj operacji">
            {(
              [
                ['all', 'Wszystkie'],
                ['in', 'Wpływy'],
                ['out', 'Wydatki'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTxFilter(k)}
                aria-pressed={txFilter === k}
                className={`h-7 rounded-full border px-2.5 text-xs ${txFilter === k ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground hover:text-foreground'}`}
              >
                {l}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-1">
          {txs === null ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : shownTx.length === 0 ? (
            <p className="text-sm text-muted-foreground">Brak operacji.</p>
          ) : (
            <div className="divide-y">
              {shownTx.map(t => (
                <div key={t.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums text-muted-foreground">{t.booking_date}</span>
                      <span className="truncate font-medium">{t.counterparty_name || '—'}</span>
                      {(t.transfer_kind === 'own' || t.transfer_kind === 'vat') && <Badge variant="secondary">przelew własny</Badge>}
                      {t.status === 'matched' && (t.payments?.length ?? 0) > 0 && (
                        <span className="text-xs text-emerald-700 dark:text-emerald-400">{t.payments!.map(p => p.number).filter(Boolean).join(', ') || 'rozliczona'}</span>
                      )}
                    </div>
                    {t.title && <div className="truncate text-xs text-muted-foreground">{t.title}</div>}
                  </div>
                  <div className={`shrink-0 font-semibold tabular-nums ${t.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{money(t.amount, t.currency)}</div>
                </div>
              ))}
            </div>
          )}
          {txs && txs.length >= 300 && (
            <p className="pt-2 text-xs text-muted-foreground">
              Pokazano 300 najnowszych.{' '}
              <Link href={`/invoices/bank?account=${a.id}&filter=all`} className="underline">
                Cała historia w Wyciągach bankowych
              </Link>
            </p>
          )}
        </CardContent>
      </Card>

      {flows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Przepływy z innymi rachunkami firmy ({flows.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {flows.map(f => (
              <div key={f.id} className="flex flex-col gap-1 rounded-md border p-3 text-sm md:flex-row md:items-center md:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-muted-foreground">{f.date}</span>
                    <span className="font-medium">{label(f.from_account_id)}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="font-medium">{label(f.to_account_id)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="secondary">{f.kind === 'vat' ? 'przeksięgowanie VAT' : 'przelew własny'}</Badge>
                    {f.paired_tx_id ? (
                      <span className="text-emerald-700 dark:text-emerald-400">obie strony w wyciągach{f.pair_date && f.pair_date !== f.date ? ` (wpływ ${f.pair_date})` : ''}</span>
                    ) : (
                      <span className="text-muted-foreground">brak drugiej strony w wyciągach ({label(f.missing_side === 'to' ? f.to_account_id : f.from_account_id)})</span>
                    )}
                    {f.manual && <span className="text-muted-foreground">oznaczone ręcznie</span>}
                  </div>
                  {f.title && <div className="truncate text-xs text-muted-foreground">{f.title}</div>}
                </div>
                <div className="shrink-0 font-semibold tabular-nums">{money(f.amount, f.currency)}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ustawienia rachunku</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[2fr_1fr] md:items-end">
          <div className="space-y-1">
            <Label htmlFor="acc-name">Nazwa robocza</Label>
            <div className="flex gap-2">
              <Input
                id="acc-name"
                ref={nameRef}
                placeholder="np. PKO główny, mBank zapasowy"
                value={name}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && nameChanged && patch(a, { name }, 'Zapisano nazwę')}
              />
              {nameChanged && (
                <Button size="icon" onClick={() => patch(a, { name }, 'Zapisano nazwę')} disabled={busy} aria-label="Zapisz nazwę">
                  <Save className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="acc-kind">Rodzaj rachunku</Label>
            <select
              id="acc-kind"
              className={`${selectCls} w-full`}
              value={a.kind}
              disabled={busy}
              onChange={e => patch(a, { kind: e.target.value }, e.target.value === 'main' ? 'Ustawiono rachunek główny (domyślny na fakturach)' : 'Zmieniono rodzaj rachunku')}
            >
              {KINDS.map(k => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </div>
          {a.source === 'detected' && (
            <div className="md:col-span-2">
              <Button size="sm" variant="ghost" onClick={() => reject(a)} disabled={busy}>
                To nie jest rachunek firmy
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
