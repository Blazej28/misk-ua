'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { useModuleEnabled } from '@/lib/use-company-access'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Archive, FileText, FolderKanban, ShoppingCart, type LucideIcon } from 'lucide-react'
import { InvoiceListView } from '@/components/ksef/invoice-list-view'
import { SalesInvoiceList } from '@/components/invoicing/sales-invoice-list'
import { ProjectsList } from '@/components/invoicing/projects-list'
import { ArchivedInvoiceList } from '@/components/invoicing/archived-invoice-list'
import { PhotoInvoicesCard } from '@/components/invoicing/photo-invoices-card'
import { PurchasesToDescribeCard } from '@/components/invoicing/purchase-describe'
import { OtherSubjectInvoicesCard } from '@/components/invoicing/other-subject-invoices'
import { MyApprovalsCard } from '@/components/approvals/my-approvals-card'

/** Faktury firmy: sprzedaż (wystawione w aplikacji + pobrane z KSeF) i zakupy (z KSeF). */
export default function InvoicesPage() {
  return (
    <Suspense>
      <InvoicesTabs />
    </Suspense>
  )
}

/** Przewracanie kartki: nowa zakładka lekko wjeżdża od dołu. */
const SHEET = 'mt-0 animate-in fade-in-0 slide-in-from-bottom-2 duration-300'

function InvoicesTabs() {
  const { activeCompany } = useApp()
  const param = useSearchParams().get('tab')
  // Moduł „Projekty i zakresy” wyłączony w firmie: bez zakładki Projekty
  const projectsOn = useModuleEnabled(activeCompany?.id, 'projects')
  const known = (p: string | null) =>
    (p === 'projects' && projectsOn) || p === 'purchases' || p === 'archive' ? (p as string) : 'sales'
  const [tab, setTab] = useState(known(param))
  useEffect(() => {
    setTab(known(param))
  }, [param, projectsOn])
  // Zakładka w adresie — „Wstecz” z podglądu faktury wraca do tej samej zakładki
  const changeTab = (v: string) => {
    setTab(v)
    const sp = new URLSearchParams(window.location.search)
    sp.set('tab', v)
    if (v !== 'purchases') {
      sp.delete('m')
      sp.delete('unpaid')
      sp.delete('p')
      sp.delete('kat')
    }
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${sp.toString()}`)
  }
  const tabs: { value: string; label: string; short: string; icon: LucideIcon }[] = [
    { value: 'sales', label: 'Sprzedaż (wystawione)', short: 'Sprzedaż', icon: FileText },
    { value: 'purchases', label: 'Zakupy', short: 'Zakupy', icon: ShoppingCart },
    ...(projectsOn ? [{ value: 'projects', label: 'Projekty', short: 'Projekty', icon: FolderKanban }] : []),
    { value: 'archive', label: 'Archiwum', short: 'Archiwum', icon: Archive },
  ]
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Tabs value={tab} onValueChange={changeTab} className="gap-0">
          {/* Zakładki jak w segregatorze: aktywna łączy się z kartką poniżej, pozostałe są lekko schowane */}
          <TabsList className="relative z-10 -mb-px flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-0 bg-transparent p-0 pt-1 shadow-none [scrollbar-width:none]">
            {tabs.map(t => (
              <TabsTrigger
                key={t.value}
                value={t.value}
                className="group relative mt-2 h-auto flex-none gap-1.5 rounded-b-none rounded-t-2xl border border-b-0 border-border/60 bg-muted/70 px-3 py-2 text-[13px] font-medium text-muted-foreground shadow-none transition-all duration-200 data-[state=inactive]:hover:mt-1 data-[state=inactive]:hover:bg-muted data-[state=inactive]:hover:text-foreground data-[state=active]:mt-0 data-[state=active]:border-border data-[state=active]:bg-card dark:data-[state=active]:border-border dark:data-[state=active]:bg-card data-[state=active]:pb-2.5 data-[state=active]:text-foreground data-[state=active]:shadow-[0_-4px_10px_-6px_rgb(0_0_0/0.15)] sm:px-4 sm:text-sm"
              >
                <t.icon className="h-4 w-4 opacity-70 group-data-[state=active]:text-[oklch(0.55_0.12_166)] group-data-[state=active]:opacity-100" />
                <span className="sm:hidden">{t.short}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <div className={`rounded-2xl border border-border bg-card p-3 shadow-soft sm:p-5 ${tab === tabs[0].value ? 'rounded-tl-none' : ''}`}>
          <TabsContent value="sales" className={SHEET}>
            {activeCompany ? (
              <>
                <MyApprovalsCard key={`a-${activeCompany.id}`} companyId={activeCompany.id} kind="sale" />
                <PhotoInvoicesCard key={`s-${activeCompany.id}`} companyId={activeCompany.id} kind="sales" />
                <SalesInvoiceList companyId={activeCompany.id} />
              </>
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="projects" className={SHEET}>
            {activeCompany && projectsOn ? (
              <ProjectsList companyId={activeCompany.id} />
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="archive" className={SHEET}>
            {activeCompany ? (
              <ArchivedInvoiceList companyId={activeCompany.id} />
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="purchases" className={SHEET}>
            {activeCompany && <MyApprovalsCard key={`a-${activeCompany.id}`} companyId={activeCompany.id} kind="ksef" />}
            {activeCompany && <PurchasesToDescribeCard key={`d-${activeCompany.id}`} companyId={activeCompany.id} />}
            {activeCompany && <OtherSubjectInvoicesCard key={`o-${activeCompany.id}`} companyId={activeCompany.id} />}
            {activeCompany && <PhotoInvoicesCard key={`c-${activeCompany.id}`} companyId={activeCompany.id} kind="cost" />}
            <InvoiceListView
              fixedSubjectType="Subject2"
              title="Faktury zakupowe"
              subtitle="Faktury kosztowe pobrane z KSeF"
            />
          </TabsContent>
          </div>
        </Tabs>
      </div>
    </div>
  )
}
