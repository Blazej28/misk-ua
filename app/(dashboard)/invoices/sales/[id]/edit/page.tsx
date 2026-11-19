'use client'

import { use } from 'react'
import { useApp } from '@/lib/context'
import { InvoiceEditor } from '@/components/invoicing/invoice-editor'

export default function EditSalesInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  if (!activeCompany) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę.</div>
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <InvoiceEditor companyId={activeCompany.id} invoiceId={id} />
    </div>
  )
}
