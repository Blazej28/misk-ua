'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { InvoicingModeNotice } from '@/components/company/invoicing-mode-notice'
import { InvoiceEditor } from '@/components/invoicing/invoice-editor'

function NewInvoice() {
  const { activeCompany } = useApp()
  const sp = useSearchParams()
  const correctId = sp.get('korekta') ?? undefined
  const kind = sp.get('rodzaj') ?? undefined
  const fromAdvanceId = sp.get('zaliczka') ?? undefined
  if (!activeCompany) {
    return <div className="p-6 text-center text-muted-foreground">Wybierz firmę, aby wystawić fakturę.</div>
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <InvoicingModeNotice companyId={activeCompany.id} />
      <InvoiceEditor
        key={correctId ?? fromAdvanceId ?? kind ?? 'new'}
        companyId={activeCompany.id}
        correctId={correctId}
        initialKind={kind}
        fromAdvanceId={fromAdvanceId}
      />
    </div>
  )
}

export default function NewInvoicePage() {
  return (
    <Suspense fallback={null}>
      <NewInvoice />
    </Suspense>
  )
}
