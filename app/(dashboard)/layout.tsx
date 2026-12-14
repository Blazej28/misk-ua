'use client'

import { FileDropGuard } from '@/components/file-drop-guard'
import { SidebarAutoCollapse } from '@/components/nav/sidebar-auto-collapse'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar'
import { AppProvider } from '@/lib/context'
import { DataStoreProvider } from '@/lib/store'
import { useAuth } from '@/lib/auth'
import { KsefDailySync } from '@/components/ksef/ksef-daily-sync'
import { ModuleGate } from '@/components/modules/module-gate'
import { ActivityTracker } from '@/components/activity/activity-tracker'
import { ErrorReporter } from '@/components/activity/error-reporter'
import { ValueSurvey } from '@/components/value-survey/value-survey'
import { OnboardingGate, OnboardingSuggestion } from '@/components/onboarding/onboarding-gate'
import { PrivacyConsentGate } from '@/components/privacy/privacy-consent-gate'
import { DemoBannerGate } from '@/components/demo/demo-banner-gate'
import { PendingInvitationsBanner } from '@/components/team/pending-invitations-banner'
import { PreviewAsBar } from '@/components/nimda/preview-as'
import { SupportAccessDialog } from '@/components/nimda/support-access-dialog'
import { PhoneClaimsDialog } from '@/components/whatsapp/phone-claims-dialog'
import { BrandColorApplier } from '@/components/brand/brand-color-applier'
import { usePathname } from 'next/navigation'
import { MobileBottomNav } from '@/components/nav/mobile-bottom-nav'
import { MiskaLoadingScreen } from '@/components/brand/miska-loading-screen'
import { PanelV2SectionTabs } from '@/components/nav/panel-v2-nav'
import { Suspense } from 'react'
import { CalendarSheet, CalendarSideDock } from '@/components/cal-panel/calendar-panel'
import { AbsenceBanner } from '@/components/absences/absence-banner'

const MiskaFloatingChat = dynamic(() => import('@/components/si-msk/miska-floating-chat').then(mod => ({ default: mod.MiskaFloatingChat })), { ssr: false })
const PersonalIntroDialog = dynamic(() => import('@/components/personal/personal-intro-dialog').then(mod => ({ default: mod.PersonalIntroDialog })), { ssr: false })

// Lazy load heavy components
const NewAddressNotice = dynamic(() => import('@/components/pwa/new-address-notice').then(mod => ({ default: mod.NewAddressNotice })), { ssr: false })
const AppSidebar = dynamic(() => import('@/components/app-sidebar').then(mod => ({ default: mod.AppSidebar })), {
  loading: () => <div className="w-64 bg-sidebar" />
})
const AppHeader = dynamic(() => import('@/components/app-header').then(mod => ({ default: mod.AppHeader })), {
  loading: () => <div className="h-16 border-b bg-background/80" />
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

  const pathname = usePathname()
  const onPersonal = !!pathname && (pathname === '/prywatne' || pathname.startsWith('/prywatne/'))
  // Konto bez żadnej firmy: najpierw dołączenie do firmy (zaproszenie albo prośba).
  // Wyjątek: osoba z kontem prywatnym (własne podatki) trafia do swojego panelu prywatnego.
  const noCompanies = !!currentUser && currentUser.role !== 'super_admin' && currentUser.has_companies === false
  const needsJoin = noCompanies && !currentUser?.has_personal
  const needsPersonal = noCompanies && !!currentUser?.has_personal && !onPersonal
  // Konto prywatne ma własną, ciepłą kolorystykę (globals.css: html[data-account="personal"])
  useEffect(() => {
    const el = document.documentElement
    if (onPersonal) el.dataset.account = 'personal'
    else delete el.dataset.account
    return () => {
      delete el.dataset.account
    }
  }, [onPersonal])
  useEffect(() => {
    // Konto demo bez firmy (firma demo skasowana po 14 dniach): wybór demo zamiast dołączania do firmy
    if (needsJoin && currentUser?.is_demo) router.replace('/demo')
    // Protokolant bez własnej firmy: jego panel protokołów zamiast dołączania do firmy
    else if (needsJoin && currentUser?.protocol_writer) router.replace('/protokolant')
    else if (needsJoin) router.replace('/join')
    else if (needsPersonal) router.replace('/prywatne')
  }, [needsJoin, needsPersonal, router, currentUser?.is_demo, currentUser?.protocol_writer])
  
  if (isLoading) {
    return <MiskaLoadingScreen />
  }
  
  if (!isAuthenticated || needsJoin || needsPersonal) {
    return null
  }
  
  return (
    <AppProvider initialUserId={currentUser?.id}>
      <KsefDailySync />
      <ActivityTracker />
      <ErrorReporter />
      <ValueSurvey />
      <FileDropGuard />
      <PrivacyConsentGate />
      <NewAddressNotice />
      <PersonalIntroDialog />
      {/* Nowa firma: obowiązkowy onboarding zamiast panelu (konto prywatne bez zmian) */}
      <OnboardingGate disabled={onPersonal}>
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
            {!onPersonal && <CalendarSideDock side="left" />}
            <main className="min-w-0 flex-1 overflow-auto px-4 pt-2 pb-4 max-md:px-3 max-md:pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:px-8 lg:pt-3 lg:pb-6 dashboard-main">
              <BrandColorApplier />
              <PreviewAsBar />
              <SupportAccessDialog />
              {!currentUser?.is_demo && <PhoneClaimsDialog />}
              <DemoBannerGate />
              {/* «Запланована відсутність: …» z bieżącego miesiąca (gdy panel kalendarza nie jest widoczny z boku) */}
              {!onPersonal && <AbsenceBanner />}
              {/* Zaproszenie do kolejnej firmy: „Dodaj firmę” bez linku z maila */}
              <PendingInvitationsBanner />
              {/* Panel księgowej 2.0: podzakładki otwartej zakładki nad treścią */}
              {!onPersonal && (
                <Suspense fallback={null}>
                  <PanelV2SectionTabs />
                </Suspense>
              )}
              <OnboardingSuggestion />
              <ModuleGate>{children}</ModuleGate>
            </main>
            {!onPersonal && <CalendarSideDock side="right" />}
          </div>
          {!onPersonal && <CalendarSheet />}
        </SidebarInset>
        <MobileBottomNav />
      </SidebarProvider>
      </OnboardingGate>
      <MiskaFloatingChat />
    </AppProvider>
  )
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <DataStoreProvider>
      <DashboardContent>
        {children}
      </DashboardContent>
    </DataStoreProvider>
  )
}
