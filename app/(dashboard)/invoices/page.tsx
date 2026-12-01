'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { useModuleEnabled } from '@/lib/use-company-access'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InvoiceListView } from '@/components/ksef/invoice-list-view'
import { SalesInvoiceList } from '@/components/invoicing/sales-invoice-list'
import { ProjectsList } from '@/components/invoicing/projects-list'
import { ArchivedInvoiceList } from '@/components/invoicing/archived-invoice-list'
import { PhotoInvoicesCard } from '@/components/invoicing/photo-invoices-card'
import { EmailInboxCard } from '@/components/invoicing/email-inbox-card'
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
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList className="mb-6">
            <TabsTrigger value="sales">Sprzedaż (wystawione)</TabsTrigger>
            <TabsTrigger value="purchases">Zakupy</TabsTrigger>
            {projectsOn && <TabsTrigger value="projects">Projekty</TabsTrigger>}
            <TabsTrigger value="archive">Archiwum</TabsTrigger>
          </TabsList>
          <TabsContent value="sales">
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
          <TabsContent value="projects">
            {activeCompany && projectsOn ? (
              <ProjectsList companyId={activeCompany.id} />
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="archive">
            {activeCompany ? (
              <ArchivedInvoiceList companyId={activeCompany.id} />
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="purchases">
            {activeCompany && <MyApprovalsCard key={`a-${activeCompany.id}`} companyId={activeCompany.id} kind="ksef" />}
            {activeCompany && <PurchasesToDescribeCard key={`d-${activeCompany.id}`} companyId={activeCompany.id} />}
            {activeCompany && <OtherSubjectInvoicesCard key={`o-${activeCompany.id}`} companyId={activeCompany.id} />}
            {activeCompany && <EmailInboxCard key={`e-${activeCompany.id}`} companyId={activeCompany.id} />}
            {activeCompany && <PhotoInvoicesCard key={`c-${activeCompany.id}`} companyId={activeCompany.id} kind="cost" />}
            <InvoiceListView
              fixedSubjectType="Subject2"
              title="Faktury zakupowe"
              subtitle="Faktury kosztowe pobrane z KSeF"
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
