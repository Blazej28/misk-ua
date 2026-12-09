'use client'

import { Suspense, useEffect } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ChevronRight, Loader2, Settings } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { KIND_LABEL } from '@/lib/bank/accounts'
import { InfoTip } from '@/components/personal/info-tip'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { CashSummaryCard } from '@/components/bank/cash-summary-card'
import { AccountantHiddenNote, byKind, money, shortAccount, useBankOverview, type Account } from '@/components/bank/accounts-shared'

export default function BankAccountsPage() {
  return (
    <Suspense>
      <BankAccounts />
    </Suspense>
  )
}

/**
 * Rachunki firmy – sam podgląd (jak lista kont w bankowości): gotówka w kasie,
 * kafelki rachunków. Klik w kafelek → szczegóły rachunku (historia, wpływy i wydatki, nazwa, rodzaj).
 * Dodawanie i usuwanie rachunków: Ustawienia → Integracje → „Rachunki bankowe” (/integrations/bank). W UA nie ma połączenia z bankiem (Enable Banking działa tylko w EOG).
 */
function BankAccounts() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const router = useRouter()
  const sp = useSearchParams()
  const { data, error } = useBankOverview(cid)

  // Stary link z komunikatu „Dodano nowy rachunek” (…?rename=id) → szczegóły rachunku z polem nazwy
  const rename = sp.get('rename')
  useEffect(() => {
    if (rename) router.replace(`/invoices/bank/accounts/${encodeURIComponent(rename)}?rename=1`)
  }, [rename, router])

  const active = (data?.accounts ?? []).filter(a => a.status === 'active').sort(byKind)

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <BankPageTabs />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold">
          Rachunki firmy{' '}
          <InfoTip icon="help" label="Co tu widać?">
            Podgląd rachunków firmy. Kliknij kafelek rachunku, żeby zobaczyć jego historię, wpływy i wydatki, nadać nazwę roboczą albo zmienić rodzaj (główny, dodatkowy, VAT). Rachunek z nowego wyciągu dodaje się sam. Ręczne dodawanie rachunku: Ustawienia → Integracje → Rachunki bankowe.
          </InfoTip>
        </h1>
      </div>

      {cid && <CashSummaryCard companyId={cid} />}
      {!!data?.hidden_from_accountant && <AccountantHiddenNote count={data.hidden_from_accountant} any={active.length > 0} />}

      {error && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {!data && !error && (
        <div className="flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {data && (
        <>
          {active.length === 0 && !data.hidden_from_accountant && (
            <p className="text-sm text-muted-foreground">
              Nie ma jeszcze rachunków. Wgraj wyciąg w zakładce Wyciągi bankowe albo dodaj rachunek w{' '}
              <Link href="/integrations/bank" className="underline">
                Ustawienia → Integracje → Rachunki bankowe
              </Link>
              .
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {active.map(a => (
              <AccountTile key={a.id} a={a} />
            ))}
          </div>

          {data.invalid_counterparty > 0 && (
            <p className="text-xs text-muted-foreground">
              {data.invalid_counterparty} operacji ma błędny numer rachunku kontrahenta (suma kontrolna się nie zgadza, zwykle błąd odczytu PDF). Są oznaczone na liście operacji.
            </p>
          )}

          <Link href="/integrations/bank" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline">
            <Settings className="h-4 w-4" /> Dodaj albo przywróć rachunek (Ustawienia → Integracje → Rachunki bankowe)
          </Link>
        </>
      )}
    </div>
  )
}

/** Kafelek rachunku jak w bankowości: bank, nazwa, skrócony numer, wpływy i wydatki, liczba operacji. */
function AccountTile({ a }: { a: Account }) {
  const s = a.stats
  const bc = a.balance_check
  const mismatch = bc && Math.abs(bc.diff) >= 0.005
  return (
    <Link
      href={`/invoices/bank/accounts/${a.id}`}
      className="group flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs transition-colors hover:border-primary/50 hover:bg-muted/30"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{a.bank_name || a.check.bank || 'bank nierozpoznany'}</span>
            <Badge variant={a.kind === 'main' ? 'default' : 'secondary'} className="h-5 px-1.5 text-[11px]">
              {KIND_LABEL[a.kind]}
            </Badge>
          </div>
          <div className="truncate font-medium">{a.name || KIND_LABEL[a.kind]}</div>
          <div className="font-mono text-xs tabular-nums text-muted-foreground">{shortAccount(a.account_number)}</div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <div className="mt-auto flex items-end justify-between gap-2">
        <div className="space-y-0.5 text-xs tabular-nums text-muted-foreground">
          <div className="flex items-center gap-1">
            <ArrowDownLeft className="h-3 w-3 text-emerald-600" /> {money(s.inflow + s.transfersIn, a.currency)}
          </div>
          <div className="flex items-center gap-1">
            <ArrowUpRight className="h-3 w-3" /> {money(s.outflow + s.transfersOut, a.currency)}
          </div>
        </div>
        <div className="text-right">
          {bc ? (
            <>
              <div className="text-xs text-muted-foreground">Saldo w banku</div>
              <div className="text-lg font-semibold tabular-nums">{money(bc.bank, bc.currency)}</div>
            </>
          ) : (
            <div className="text-xs text-muted-foreground">{s.count ? `${s.count} operacji` : 'brak operacji'}</div>
          )}
        </div>
      </div>
      {mismatch && (
        <p className="flex items-center gap-1 text-xs text-red-700">
          <AlertTriangle className="h-3.5 w-3.5" /> Nie zgadza się z bankiem o {money(Math.abs(bc!.diff), bc!.currency)}
        </p>
      )}
    </Link>
  )
}
