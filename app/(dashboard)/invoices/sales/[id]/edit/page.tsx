'use client'

import { use, useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { InvoiceEditor } from '@/components/invoicing/invoice-editor'
import { api } from '@/lib/http/client'
import { useFollowCompany } from '@/lib/use-follow-company'

export default function EditSalesInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  // Firma faktury, nie aktywna firma: edytor ładuje ustawienia, produkty i numerację właściciela faktury.
  const [ownerId, setOwnerId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    api<{ invoice: { company_id: string } }>(`/api/invoicing/invoices/${id}`)
      .then(r => setOwnerId(r.invoice.company_id))
      .catch(() => setOwnerId(null))
      .finally(() => setLoaded(true))
  }, [id])
  const { mismatch } = useFollowCompany(ownerId)
  const companyId = ownerId ?? activeCompany?.id
  if (!loaded) return <div className="p-6 text-center text-muted-foreground">Ładowanie…</div>
  if (mismatch) return <div className="p-6 text-center text-muted-foreground">Przełączam firmę…</div>
  if (!companyId) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę.</div>
  return (
    <div className="mx-auto max-w-6xl px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <InvoiceEditor key={companyId} companyId={companyId} invoiceId={id} />
    </div>
  )
}
