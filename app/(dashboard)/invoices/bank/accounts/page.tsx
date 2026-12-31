'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ChevronRight, Loader2, Settings } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { PeriodSwitch, periodChoices, type MoneyPeriod } from '@/components/bank/account-money'
import { KIND_LABEL } from '@/lib/bank/accounts'
import { InfoTip } from '@/components/personal/info-tip'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { CashSummaryCard } from '@/components/bank/cash-summary-card'
import { VerifyAccount } from '@/components/bank/refresh-account'
import { RefreshAllBanks } from '@/components/bank/refresh-all-banks'
import {
  AccountantHiddenNote,
  BankBalanceValue,
  byKind,
  miskBalance,
  mirrorNote,
  money,
  shortAccount,
  useBankOverview,
  type Account,
  type Stats,
} from '@/components/bank/accounts-shared'

export default function BankAccountsPage() {
  return (
    <Suspense>
      <BankAccounts />
    </Suspense>
  )
}

/**
 * Rachunki firmy – sam podgląd (jak lista kont w bankowości): tytuł z wyborem okresu i „Odśwież teraz”, gotówka w kasie,
 * kafelki rachunków. Klik w kafelek → szczegóły rachunku (historia, wpływy i wydatki, MT940, nazwa, rodzaj).
 * Łączenie z bankiem i dodawanie rachunków: Ustawienia → Integracje → „Bank – rachunki i połączenia” (/integrations/bank).
 */
function BankAccounts() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const router = useRouter()
  const sp = useSearchParams()
  const { data, error, load } = useBankOverview(cid)
  const [period, setPeriod] = useState<MoneyPeriod | null>(null)

  // Stary link z komunikatu „Dodano nowy rachunek” (…?rename=id) → szczegóły rachunku z polem nazwy
  const rename = sp.get('rename')
  useEffect(() => {
    if (rename) router.replace(`/invoices/bank/accounts/${encodeURIComponent(rename)}?rename=1`)
  }, [rename, router])

  const active = (data?.accounts ?? []).filter(a => a.status === 'active').sort(byKind)
  const periods = useMemo(() => periodChoices((data?.accounts ?? []).map(a => a.years)), [data])
  const shownPeriod = period ?? periods.initial

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <BankPageTabs />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold">
          Rachunki firmy{' '}
          <InfoTip icon="help" label="Co tu widać?">
            Podgląd rachunków firmy. Kliknij kafelek rachunku, żeby zobaczyć jego historię, wpływy i wydatki,
            wygenerować MT940, nadać nazwę roboczą albo zmienić rodzaj (główny, dodatkowy, VAT). Rachunek z nowego
            wyciągu dodaje się sam. Połączenie z bankiem i ręczne dodawanie rachunku: Ustawienia → Integracje → Bank.
          </InfoTip>
        </h1>
        <PeriodSwitch years={periods.years} value={shownPeriod} onChange={setPeriod} />
        {cid && <RefreshAllBanks companyId={cid} onChanged={load} />}
      </div>

      {cid && <CashSummaryCard companyId={cid} />}
      {!!data?.hidden_from_accountant && (
        <AccountantHiddenNote count={data.hidden_from_accountant} any={active.length > 0} />
      )}

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
      )}
      {!data && !error && (
        <div className="flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {data && (
        <>
          {active.length === 0 && !data.hidden_from_accountant && (
            <p className="text-sm text-muted-foreground">
              Nie ma jeszcze rachunków. Wgraj wyciąg w zakładce Wyciągi bankowe albo połącz bank lub dodaj rachunek w{' '}
              <Link href="/integrations/bank" className="underline">
                Ustawienia → Integracje → Bank
              </Link>
              .
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {active.map(a => (
              <AccountTile key={a.id} a={a} period={shownPeriod} companyId={cid!} onChanged={load} />
            ))}
          </div>

          {data.invalid_counterparty > 0 && (
            <p className="text-xs text-muted-foreground">
              {data.invalid_counterparty} operacji ma błędny numer rachunku kontrahenta (suma kontrolna się nie zgadza,
              zwykle błąd odczytu PDF). Są oznaczone na liście operacji.
            </p>
          )}

          <Link
            href="/integrations/bank"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            <Settings className="h-4 w-4" /> Połącz bank, dodaj albo usuń rachunek (Ustawienia → Integracje → Bank)
          </Link>
        </>
      )}
    </div>
  )
}

const EMPTY: Stats = {
  count: 0,
  inflow: 0,
  outflow: 0,
  transfersIn: 0,
  transfersOut: 0,
  first: null,
  last: null,
  imports: 0,
  lastImport: null,
}

/** Kafelek rachunku jak w bankowości: bank, nazwa, skrócony numer, saldo po prawej na dole; pod nim, w jednym rzędzie, wpływy i wydatki z okresu. */
function AccountTile({
  a,
  period,
  companyId,
  onChanged,
}: {
  a: Account
  period: MoneyPeriod
  companyId: string
  onChanged: () => void
}) {
  const s = period === 'all' ? a.stats : (a.years?.[period] ?? EMPTY)
  const bc = a.balance_check
  const mismatch = bc && Math.abs(bc.diff) >= 0.005
  // Przycisk weryfikacji jest obok linku, nie w nim (przycisk w linku nie działa z klawiatury)
  return (
    <div className="flex flex-col rounded-xl border bg-card shadow-xs transition-colors hover:border-primary/50 hover:bg-muted/30">
      <Link href={`/invoices/bank/accounts/${a.id}`} className="group flex flex-1 flex-col gap-3 rounded-xl p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                {a.bank_name || a.check.bank || 'bank nierozpoznany'}
              </span>
              <Badge variant={a.kind === 'main' ? 'default' : 'secondary'} className="h-5 px-1.5 text-[11px]">
                {KIND_LABEL[a.kind]}
              </Badge>
            </div>
            <div className="truncate font-medium">{a.name || KIND_LABEL[a.kind]}</div>
            <div className="font-mono text-xs tabular-nums text-muted-foreground">{shortAccount(a.account_number)}</div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <div className="mt-auto space-y-2">
          <div className="text-right">
            {bc ? (
              <BankBalanceValue c={bc} />
            ) : a.mirror_estimate ? (
              <>
                <div className="text-xs text-muted-foreground" title={mirrorNote(a.mirror_estimate)}>
                  Saldo wyliczone
                </div>
                <div className="text-lg font-semibold tabular-nums">{money(a.mirror_estimate.amount, a.currency)}</div>
              </>
            ) : a.stats.count ? (
              <>
                <div
                  className="text-xs text-muted-foreground"
                  title="Bank nie podaje salda tego rachunku – suma wszystkich operacji w MiSK"
                >
                  Saldo wg MiSK
                </div>
                <div className="text-lg font-semibold tabular-nums">{money(miskBalance(a.stats), a.currency)}</div>
              </>
            ) : (
              <div className="text-xs text-muted-foreground">brak operacji</div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t pt-2 text-xs tabular-nums text-muted-foreground">
            <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Wpływy w wybranym okresie">
              <ArrowDownLeft className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />{' '}
              {money(s.inflow + s.transfersIn, a.currency)}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Wydatki w wybranym okresie">
              <ArrowUpRight className="h-3 w-3" /> {money(s.outflow + s.transfersOut, a.currency)}
            </span>
          </div>
        </div>
      </Link>
      {mismatch && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-4">
          <p className="flex items-center gap-1 text-xs text-red-700">
            <AlertTriangle className="h-3.5 w-3.5" /> Nie zgadza się z bankiem o{' '}
            {money(Math.abs(bc!.diff), bc!.currency)}
          </p>
          <VerifyAccount companyId={companyId} bankAccountId={a.id} onChanged={onChanged} />
        </div>
      )}
    </div>
  )
}
