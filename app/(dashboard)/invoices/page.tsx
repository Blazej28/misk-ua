'use client'

import { useApp } from '@/lib/context'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InvoiceListView } from '@/components/ksef/invoice-list-view'
import { SalesInvoiceList } from '@/components/invoicing/sales-invoice-list'

/** Faktury firmy: sprzedaż (wystawione w aplikacji + pobrane z KSeF) i zakupy (z KSeF). */
export default function InvoicesPage() {
  const { activeCompany } = useApp()
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Tabs defaultValue="sales">
          <TabsList className="mb-6">
            <TabsTrigger value="sales">Sprzedaż (wystawione)</TabsTrigger>
            <TabsTrigger value="purchases">Zakupy</TabsTrigger>
          </TabsList>
          <TabsContent value="sales">
            {activeCompany ? (
              <SalesInvoiceList companyId={activeCompany.id} />
            ) : (
              <p className="text-muted-foreground">Wybierz firmę.</p>
            )}
          </TabsContent>
          <TabsContent value="purchases">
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
