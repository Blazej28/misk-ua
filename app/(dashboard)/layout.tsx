'use client'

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
import { PrivacyConsentGate } from '@/components/privacy/privacy-consent-gate'

// Lazy load heavy components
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
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`)
    }
  }, [isAuthenticated, isLoading, router])

  // Konto bez żadnej firmy: najpierw dołączenie do firmy (zaproszenie albo prośba)
  const needsJoin = !!currentUser && currentUser.role !== 'super_admin' && currentUser.has_companies === false
  useEffect(() => {
    if (needsJoin) router.replace('/join')
  }, [needsJoin, router])
  
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Ładowanie...</p>
        </div>
      </div>
    )
  }
  
  if (!isAuthenticated || needsJoin) {
    return null
  }
  
  return (
    <AppProvider initialUserId={currentUser?.id}>
      <KsefDailySync />
      <ActivityTracker />
      <PrivacyConsentGate />
      <SidebarProvider>
        <div className="contents print:hidden">
          <AppSidebar />
        </div>
        <SidebarInset className="dashboard-inset min-w-0">
          <div className="contents print:hidden">
            <AppHeader />
          </div>
          <main className="flex-1 overflow-auto p-4 lg:px-8 lg:py-6 dashboard-main">
            <ModuleGate>{children}</ModuleGate>
          </main>
        </SidebarInset>
      </SidebarProvider>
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
