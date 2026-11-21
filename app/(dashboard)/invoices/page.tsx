'use client'

import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Suspense, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InvoiceListView } from '@/components/ksef/invoice-list-view'
import { SalesInvoiceList } from '@/components/invoicing/sales-invoice-list'
import { ProjectsList } from '@/components/invoicing/projects-list'
import { ArchivedInvoiceList } from '@/components/invoicing/archived-invoice-list'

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
  const known = (p: string | null) => (p === 'projects' || p === 'purchases' || p === 'archive' ? p : 'sales')
  const [tab, setTab] = useState(known(param))
  useEffect(() => {
    setTab(known(param))
  }, [param])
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
            <TabsTrigger value="projects">Projekty</TabsTrigger>
            <TabsTrigger value="archive">Archiwum</TabsTrigger>
          </TabsList>
          <TabsContent value="sales">
            {activeCompany ? (
              <SalesInvoiceList companyId={activeCompany.id} />
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="projects">
            {activeCompany ? (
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
            <div className="mb-3 flex justify-end">
              <Button variant="outline" asChild>
                <Link href="/invoices/cost">
                  <Plus className="mr-2 h-4 w-4" /> Dodaj fakturę kosztową
                </Link>
              </Button>
            </div>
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
