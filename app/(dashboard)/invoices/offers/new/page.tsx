'use client'

import { useApp } from '@/lib/context'
import { OfferEditor } from '@/components/invoicing/offer-editor'

export default function NewOfferPage() {
  const { activeCompany } = useApp()
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      {activeCompany ? <OfferEditor companyId={activeCompany.id} /> : <p className="text-muted-foreground">Wybierz firmę.</p>}
    </div>
  )
}
