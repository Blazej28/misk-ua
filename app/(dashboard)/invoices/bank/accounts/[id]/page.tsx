'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, FileDown, Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { AccountMoney, PeriodSwitch, periodChoices, type MoneyPeriod } from '@/components/bank/account-money'
import { Mt940ExportDialog } from '@/components/bank/mt940-export-dialog'
import { KIND_LABEL, prettyAccount, tailOf } from '@/lib/bank/accounts'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { AccountHistory } from '@/components/bank/account-history'
import { AccountRefreshButton, AccountVerifyButton, useAccountRefresh } from '@/components/bank/refresh-account'
import {
  BalanceCheckNote,
  BankBalanceValue,
  KINDS,
  miskBalance,
  mirrorNote,
  SOURCE_LABEL,
  money,
  selectCls,
  useBankOverview,
  type Account,
} from '@/components/bank/accounts-shared'

export default function BankAccountDetailsPage() {
  return (
    <Suspense>
      <AccountDetails />
    </Suspense>
  )
}

/** Szczegóły rachunku (klik w kafelek na Rachunkach firmy): historia operacji, wpływy i wydatki, MT940, nazwa robocza, rodzaj. */
function AccountDetails() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const sp = useSearchParams()
  const { data, error, load } = useBankOverview(cid)
  const a = data?.accounts.find(x => x.id === id) ?? null
  const refresher = useAccountRefresh(cid, id, load)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [period, setPeriod] = useState<MoneyPeriod | null>(null)
  const [mt940, setMt940] = useState(false)
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (a) setName(a.name ?? '')
  }, [a?.id, a?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  // Wejście z komunikatu „Dodano nowy rachunek” — od razu pole nazwy
  useEffect(() => {
    if (a && sp.get('rename')) nameRef.current?.focus()
  }, [a?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const periods = useMemo(() => periodChoices(a ? [a.years] : []), [a])
  const shownPeriod = period ?? periods.initial
  const byId = useMemo(() => new Map((data?.accounts ?? []).map(x => [x.id, x])), [data])
  const label = (aid: string | null) => {
    const x = aid ? byId.get(aid) : undefined
    return x ? `${x.name || KIND_LABEL[x.kind]} ${tailOf(x.account_number)}` : 'rachunek spoza listy'
  }
  const flows = (data?.flows ?? []).filter(f => f.from_account_id === id || f.to_account_id === id)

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
      description: 'Przywrócisz go w Ustawienia → Integracje → Bank → „Usunięte rachunki”.',
      duration: 20000,
      action: {
        label: 'Cofnij',
        onClick: () => patch(acc, { status: 'active' }, 'Przywrócono rachunek wraz z przelewami własnymi'),
      },
    })
    router.push('/invoices/bank/accounts')
  }

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  const back = (
    <Link
      href="/invoices/bank/accounts"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" /> Rachunki firmy
    </Link>
  )

  if (error)
    return (
      <div className="space-y-4 p-4 md:p-6">
        {back}
        <p className="text-sm text-destructive">{error}</p>
      </div>
    )
  if (!data)
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  if (!a)
    return (
      <div className="space-y-4 p-4 md:p-6">
        {back}
        <p className="text-sm text-muted-foreground">Nie znaleziono tego rachunku w tej firmie.</p>
      </div>
    )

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
            {a.check.valid && (
              <CheckCircle2
                className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
                aria-label="Numer poprawny (suma kontrolna)"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>
              {a.bank_name || a.check.bank || 'bank nierozpoznany'} · {a.currency}
            </span>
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
            <BankBalanceValue c={a.balance_check} size="2xl" />
          </div>
        )}
        {!a.balance_check && a.mirror_estimate && (
          <div className="ml-auto text-right">
            <div className="text-xs text-muted-foreground">Saldo wyliczone</div>
            <div className="text-2xl font-semibold tabular-nums">{money(a.mirror_estimate.amount, a.currency)}</div>
            <div className="max-w-72 text-[11px] text-muted-foreground">{mirrorNote(a.mirror_estimate)}</div>
          </div>
        )}
        {!a.balance_check && !a.mirror_estimate && s.count > 0 && (
          <div className="ml-auto text-right">
            <div className="text-xs text-muted-foreground">Saldo wg MiSK</div>
            <div className="text-2xl font-semibold tabular-nums">{money(miskBalance(s), a.currency)}</div>
            <div className="max-w-56 text-[11px] text-muted-foreground">
              Bank nie podaje salda tego rachunku przez połączenie – to suma wszystkich operacji w MiSK.
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <AccountRefreshButton r={refresher} showState />
        {s.count > 0 && (
          <Button size="sm" variant="outline" onClick={() => setMt940(true)}>
            <FileDown className="mr-2 h-4 w-4" /> Wyciąg MT940 / PDF / TXT
          </Button>
        )}
        {s.count > 0 && (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/invoices/bank?account=${a.id}&filter=all`}>Rozliczaj z fakturami w Wyciągach</Link>
          </Button>
        )}
      </div>
      {cid && (
        <Mt940ExportDialog
          companyId={cid}
          accounts={[a]}
          defaultAccountId={a.id}
          open={mt940}
          onOpenChange={setMt940}
        />
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
          <CardTitle className="text-base">Wpływy i wydatki</CardTitle>
          <PeriodSwitch years={periods.years} value={shownPeriod} onChange={setPeriod} />
        </CardHeader>
        <CardContent className="space-y-3">
          <AccountMoney kind={a.kind} currency={a.currency} stats={s} years={a.years} period={shownPeriod} />
          {a.balance_check && (
            <BalanceCheckNote
              c={a.balance_check}
              onChanged={load}
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <AccountVerifyButton r={refresher} />
                  <AccountRefreshButton r={refresher} compact />
                </div>
              }
            />
          )}
          {!s.count && (
            <p className="text-xs text-muted-foreground">
              {a.source === 'detected'
                ? 'Brak wyciągu z tego rachunku. Widzimy go tylko jako drugą stronę przelewów.'
                : 'Brak operacji z wyciągów.'}
            </p>
          )}
        </CardContent>
      </Card>

      {cid && <AccountHistory companyId={cid} accountId={a.id} onChanged={load} openTx={sp.get('tx')} />}

      {flows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Przepływy z innymi rachunkami firmy ({flows.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {flows.map(f => (
              <div
                key={f.id}
                className="flex flex-col gap-1 rounded-md border p-3 text-sm md:flex-row md:items-center md:justify-between"
              >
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
                      <span className="text-emerald-700 dark:text-emerald-400">
                        obie strony w wyciągach{f.pair_date && f.pair_date !== f.date ? ` (wpływ ${f.pair_date})` : ''}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        brak drugiej strony w wyciągach (
                        {label(f.missing_side === 'to' ? f.to_account_id : f.from_account_id)})
                      </span>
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
                <Button
                  size="icon"
                  onClick={() => patch(a, { name }, 'Zapisano nazwę')}
                  disabled={busy}
                  aria-label="Zapisz nazwę"
                >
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
              onChange={e =>
                patch(
                  a,
                  { kind: e.target.value },
                  e.target.value === 'main'
                    ? 'Ustawiono rachunek główny (domyślny na fakturach)'
                    : 'Zmieniono rodzaj rachunku',
                )
              }
            >
              {KINDS.map(k => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </div>
          {data.can_share_with_accountant && (
            <div className="flex items-start justify-between gap-3 rounded-md border p-3 md:col-span-2">
              <div className="space-y-0.5">
                <Label htmlFor="acc-accountant">Pokaż księgowej ten rachunek</Label>
                <p className="text-xs text-muted-foreground">
                  Księgowa widzi wtedy kafelek, saldo, historię operacji i wyciągi tego rachunku. Bez tego nie widzi ich
                  nigdzie w programie (także MiSKA nie poda jej salda).{' '}
                  {data.accountant_default
                    ? 'Domyślnie włączone: firma ma pełną księgowość, więc księgowa księguje wyciągi.'
                    : 'Domyślnie wyłączone: w JDG (KPiR, ryczałt, karta) księgowa nie potrzebuje sald ani wyciągów.'}
                  {a.accountant_access != null && (
                    <>
                      {' '}
                      <button
                        type="button"
                        className="underline"
                        disabled={busy}
                        onClick={() => patch(a, { accountant_access: null }, 'Przywrócono ustawienie domyślne')}
                      >
                        Przywróć domyślne
                      </button>
                    </>
                  )}
                </p>
              </div>
              <Switch
                id="acc-accountant"
                checked={a.accountant_access ?? !!data.accountant_default}
                disabled={busy}
                onCheckedChange={v =>
                  patch(
                    a,
                    { accountant_access: v },
                    v ? 'Księgowa widzi ten rachunek' : 'Rachunek ukryty przed księgową',
                  )
                }
              />
            </div>
          )}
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
