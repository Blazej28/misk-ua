'use client'

import { ClientLimitsCard } from '@/components/office/limits-card'
import { CashSummaryCard } from '@/components/bank/cash-summary-card'
import { LIMITS_CARD_ENABLED } from '@/lib/office/limits-flag'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { SetupProgress } from '@/components/client/setup-progress'
import { CompanyVerifyBanner } from '@/components/company/verify-banner'
import { ObligationsCard } from '@/components/compliance/obligations-card'
import { monthLabelLower } from '@/lib/months'
import { SettlementsHistory } from '@/components/client/settlements-history'
import { displayCompanyName } from '@/lib/company/display-name'
import { ClientHero } from '@/components/client-dashboard/client-hero'
import { Board } from '@/components/pulpit/board'
import { ClientKsefQuestionsCard } from '@/components/client-dashboard/client-ksef-questions-card'
import { ClientMissingCard } from '@/components/braki/client-missing-card'
import { CzuwanieCard } from '@/components/czuwanie/czuwanie-card'
import { ClientDueCard } from '@/components/client-dashboard/client-due-card'
import { ClientPaymentDialog } from '@/components/client-dashboard/client-payment-dialog'
import { useClientDashboard } from '@/components/client-dashboard/use-client-dashboard'
import { MonthInvoicesPanel } from '@/components/client-dashboard/month-invoices-panel'
import { TaxDueBanner } from '@/components/client-dashboard/tax-due-banner'
import { TodayCard } from '@/components/client-dashboard/today-card'
import { FirmToday } from '@/components/today-v2/firm-today'
import { OnboardingSuggestion } from '@/components/onboarding/onboarding-gate'
import { useFeature } from '@/lib/feature-flags/client'
import { MyModulesHome } from '@/components/client-dashboard/my-modules-home'

export default function ClientDashboard() {
  const a = useClientDashboard()
  const workspaceV2 = useFeature('workspace_v2').on
  const {
    activeCompany,
    viewMode,
    month,
    setMonth,
    data,
    confirming,
    openTile,
    setOpenTile,
    companyId,
    access,
    view,
    canAccounting,
    checklist,
    openItems,
    confirmComplete,
  } = a

  if (viewMode === 'accountant') {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    )
  }

  if (!access) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  const firm = activeCompany.id

  // Osoba bez dostępu do księgowości (np. tylko Kadry): od razu do Kadr (przekierowanie w efekcie wyżej)
  if (!canAccounting) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Panel klienta</p>
          <h1 className="truncate text-xl font-bold tracking-tight text-foreground" title={activeCompany.name}>
            {displayCompanyName(activeCompany.name)}
          </h1>
        </div>
        {/* Osoba z własną rolą bez księgowości (np. Brygadzista, Magazynier): kafelki jej modułów z menu */}
        <MyModulesHome />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Podatki od księgowej, jeszcze niezapłacone: na samej górze (nowy układ ma je z kwotą w „Do decyzji”) */}
      {!workspaceV2 && view.finance && <TaxDueBanner rows={a.dueRows} />}

      {/* Nowy układ: najpierw sprawy do decyzji i pieniądze, miesiąc w liczbach niżej */}
      {workspaceV2 && <FirmToday key={`firm-today-${activeCompany.id}`} a={a} />}

      {workspaceV2 && <OnboardingSuggestion place="today" />}

      {/* Hero: firma + status miesiąca */}
      {!workspaceV2 && <ClientHero a={a} />}

      {/* „Do zrobienia dziś”: prośby księgowej, pytania KSeF, podatki/ZUS i faktury po terminie */}
      {!workspaceV2 && (
        <TodayCard
          key={`today-${activeCompany.id}`}
          companyId={activeCompany.id}
          view={view}
          due={a.error ? null : data?.due}
          onRetry={a.load}
        />
      )}

      <CompanyVerifyBanner key={`cv-${activeCompany.id}`} companyId={activeCompany.id} />

      {/* Lista faktur po kliknięciu kafla „Sprzedaż” / „Zakupy” */}
      {((openTile === 'sales' && view.invoices) || (openTile === 'purchases' && view.documents)) && (
        <MonthInvoicesPanel kind={openTile} month={month} data={data} onClose={() => setOpenTile(null)} />
      )}

      {/* Karty-widżety: kolejność domyślna i nazwy w lib/pulpit/core.ts */}
      <Board
        board="firma"
        widgets={{
          'pytania-ksef': view.finance && <ClientKsefQuestionsCard key={firm} companyId={firm} />,
          braki: view.finance && <ClientMissingCard key={firm} companyId={firm} />,
          'do-zaplaty': view.finance && <ClientDueCard a={a} />,
          propozycje: view.finance && <CzuwanieCard key={firm} companyId={firm} mode="client" />,
          miesiac: workspaceV2 && <ClientHero a={a} embedded />,
          komplet: checklist && !checklist.client_confirmed_complete && (
            <Card className="border-primary/30 bg-primary/[0.03]">
              <CardContent className="p-6">
                <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
                  <div className="flex items-center gap-4">
                    <div className="rounded-full bg-primary/10 p-3">
                      <CheckCircle2 className="h-6 w-6 text-primary" />
                    </div>
                    <div>
                      <h3 className="font-semibold">Potwierdź komplet dokumentów</h3>
                      <p className="text-sm text-muted-foreground">
                        Gdy dodasz wszystkie dokumenty za {monthLabelLower(month)}, kliknij przycisk obok
                      </p>
                    </div>
                  </div>
                  <Button size="lg" disabled={openItems.length > 0 || confirming} onClick={confirmComplete}>
                    {confirming ? (
                      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="mr-2 h-5 w-5" />
                    )}
                    Potwierdzam komplet dokumentów
                  </Button>
                </div>
              </CardContent>
            </Card>
          ),
          konfiguracja: <SetupProgress key={firm} companyId={firm} />,
          obowiazki: <ObligationsCard key={firm} companyId={firm} canOpen={access?.role === 'company_owner'} />,
          kasa: view.bank && <CashSummaryCard key={firm} companyId={firm} />,
          limity: LIMITS_CARD_ENABLED && view.invoices && <ClientLimitsCard key={firm} companyId={firm} />,
          rozliczenia: companyId && view.finance && (
            <SettlementsHistory companyId={companyId} selectedMonth={month} onSelectMonth={setMonth} />
          ),
        }}
      />

      {/* Jak zapłacić */}
      <ClientPaymentDialog a={a} />
    </div>
  )
}
