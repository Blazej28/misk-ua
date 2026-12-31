'use client'

import { useApp } from '@/lib/context'
import { ImportWizard } from '@/components/invoicing/import-wizard'

/** Kreator przeniesienia faktur, kontrahentów i produktów z innego programu (Fakturownia, fakturowo.pl…). */
export default function InvoiceImportPage() {
  const { activeCompany } = useApp()
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 pt-2 pb-8 sm:px-6 lg:px-8">
        {activeCompany ? (
          <ImportWizard companyId={activeCompany.id} companyNip={activeCompany.nip} />
        ) : (
          <p className="text-muted-foreground">Wybierz firmę.</p>
        )}
      </div>
    </div>
  )
}
