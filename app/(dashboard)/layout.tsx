'use client'

import { PendingInvitationsBanner } from '@/components/team/pending-invitations-banner'

import { KeyboardShortcuts } from '@/components/nav/keyboard-shortcuts'
import { CommandSearch } from '@/components/search/command-search'
import { FileDropGuard } from '@/components/file-drop-guard'
import { SidebarAutoCollapse } from '@/components/nav/sidebar-auto-collapse'
import { AppContextMenu } from '@/components/context-menu/context-menu'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar'
import { AppProvider } from '@/lib/context'
import { DataStoreProvider } from '@/lib/store'
import { useAuth } from '@/lib/auth'
import { KsefDailySync } from '@/components/ksef/ksef-daily-sync'
import { ModuleGate } from '@/components/modules/module-gate'
import { OnboardingGate, OnboardingSuggestion } from '@/components/onboarding/onboarding-gate'
import { ActivityTracker } from '@/components/activity/activity-tracker'
import { FeatureSync } from '@/components/feature-flags/feature-sync'
import { ErrorReporter } from '@/components/activity/error-reporter'
import { ValueSurvey } from '@/components/value-survey/value-survey'
import { PrivacyConsentGate } from '@/components/privacy/privacy-consent-gate'
import { DemoBannerGate } from '@/components/demo/demo-banner-gate'
import { PreviewAsBar } from '@/components/nimda/preview-as'
import { SupportAccessDialog } from '@/components/nimda/support-access-dialog'
import { PendingInvitationsDialog } from '@/components/team/pending-invitations-dialog'
import { PhoneClaimsDialog } from '@/components/whatsapp/phone-claims-dialog'
import { BrandColorApplier } from '@/components/brand/brand-color-applier'
import { MobileBottomNav } from '@/components/nav/mobile-bottom-nav'
import { MiskaLoadingScreen } from '@/components/brand/miska-loading-screen'
import { PanelV2SectionTabs } from '@/components/nav/panel-v2-nav'
import { Suspense } from 'react'
import { CalendarSheet, CalendarSideDock } from '@/components/cal-panel/calendar-panel'
import { AbsenceBanner } from '@/components/absences/absence-banner'
import { OfflineSync } from '@/components/offline/offline-sync'
import { TourProvider } from '@/components/tour/tour-provider'
import { AgencyOnlyGate } from '@/components/work-agency/agency-shell'
import { TourCenter, TourFromLink, TourWelcome } from '@/components/tour/tour-center'

const MiskaFloatingChat = dynamic(
  () => import('@/components/si-msk/miska-floating-chat').then(mod => ({ default: mod.MiskaFloatingChat })),
  { ssr: false },
)

// Lazy load heavy components
const AppSidebar = dynamic(() => import('@/components/app-sidebar').then(mod => ({ default: mod.AppSidebar })), {
  loading: () => <div className="w-64 bg-sidebar" />,
})
const AppHeader = dynamic(() => import('@/components/app-header').then(mod => ({ default: mod.AppHeader })), {
  loading: () => <div className="h-16 border-b bg-background/80" />,
})

function DashboardContent({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, currentUser } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      // Gość na stronie głównej: publiczna strona zamiast logowania.
      if (window.location.pathname === '/') router.replace('/welcome')
      else router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
    }
  }, [isAuthenticated, isLoading, router])

  // Konto bez żadnej firmy: najpierw dołączenie do firmy (zaproszenie albo prośba).
  const noCompanies = !!currentUser && currentUser.role !== 'super_admin' && currentUser.has_companies === false
  const needsJoin = noCompanies
  useEffect(() => {
    // Konto demo bez firmy (firma demo skasowana po 7 dniach): wybór demo zamiast dołączania do firmy
    // Superadmin bez 2FA i bez firm: ekran włączenia 2FA zamiast dołączania do firmy
    if (needsJoin && currentUser?.superAdminNeeds2fa) router.replace('/nimda')
    else if (needsJoin && currentUser?.is_demo) router.replace('/demo')
    // Protokolant bez własnej firmy: jego panel protokołów zamiast dołączania do firmy
    else if (needsJoin && currentUser?.protocol_writer) router.replace('/protokolant')
    else if (needsJoin) router.replace('/join')
  }, [needsJoin, router, currentUser?.is_demo, currentUser?.protocol_writer, currentUser?.superAdminNeeds2fa])

  if (isLoading) {
    return <MiskaLoadingScreen />
  }

  if (!isAuthenticated || needsJoin) {
    return null
  }

  return (
    <AppProvider initialUserId={currentUser?.id}>
      <AgencyOnlyGate page={children}>
        {/* Samouczek krok po kroku: nakładka na program, lista pod czapką w górnym pasku (components/tour) */}
        <TourProvider>
          <KsefDailySync />
          <ActivityTracker />
          <ErrorReporter />
          <FeatureSync />
          <ValueSurvey />
          <FileDropGuard />
          <KeyboardShortcuts />
          <CommandSearch />
          <AppContextMenu />
          <PrivacyConsentGate />
          {/* Nowa firma: obowiązkowy onboarding zamiast panelu */}
          <OnboardingGate>
            <SidebarProvider>
              <SidebarAutoCollapse />
              <div className="contents print:hidden">
                <AppSidebar />
              </div>
              <SidebarInset className="dashboard-inset min-w-0">
                <div className="contents print:hidden">
                  <AppHeader />
                </div>
                {/* Panel kalendarza (domyślnie po prawej): siatka miesiąca + zadania tygodnia; układ w kółku zębatym panelu */}
                <div className="flex min-w-0 flex-1">
                  <CalendarSideDock side="left" />
                  {/* overflow-x-clip (nie overflow-auto): main nie jest wtedy kontenerem przewijania, więc poziome paski tabel (StickyXScroll) przyklejają się do dołu okna */}
                  <main className="min-w-0 flex-1 overflow-x-clip px-4 pt-2 pb-4 max-md:px-3 max-md:pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:px-8 lg:pt-3 lg:pb-6 dashboard-main">
                    <BrandColorApplier />
                    {/* Tryb offline: pasek „Brak internetu”, wysyłka nagrań i zdjęć zapisanych bez zasięgu */}
                    <OfflineSync />
                    <PreviewAsBar />
                    <SupportAccessDialog />
                    <PendingInvitationsDialog />
                    {!currentUser?.is_demo && <PhoneClaimsDialog />}
                    <DemoBannerGate />
                    {/* „Planowana nieobecność: …” z bieżącego miesiąca (gdy panel kalendarza nie jest widoczny z boku) */}
                    <AbsenceBanner />
                    {/* Panel księgowej 2.0: podzakładki otwartej zakładki nad treścią */}
                    <Suspense fallback={null}>
                      <PanelV2SectionTabs />
                    </Suspense>
                    <OnboardingSuggestion />
                    {/* Nowe konto: „Pokażę Ci program krok po kroku?” raz po pierwszym wejściu na Panel klienta */}
                    <TourWelcome />
                    {/* Link /client?samouczek=1: „Pierwsze kroki” ruszają same po zalogowaniu */}
                    <TourFromLink />
                    <ModuleGate>{children}</ModuleGate>
                  </main>
                  <CalendarSideDock side="right" />
                </div>
                <CalendarSheet />
              </SidebarInset>
              <MobileBottomNav />
            </SidebarProvider>
          </OnboardingGate>
          <MiskaFloatingChat />
          <TourCenter />
        </TourProvider>
      </AgencyOnlyGate>
    </AppProvider>
  )
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <DataStoreProvider>
      <DashboardContent>{children}</DashboardContent>
    </DataStoreProvider>
  )
}
