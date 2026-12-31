'use client'

import { useParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { OfferEditor } from '@/components/invoicing/offer-editor'

export default function OfferPage() {
  const { id } = useParams<{ id: string }>()
  const { activeCompany } = useApp()
  return (
    <div className="mx-auto max-w-6xl px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      {activeCompany ? (
        <OfferEditor key={id} companyId={activeCompany.id} offerId={id} />
      ) : (
        <p className="text-muted-foreground">Wybierz firmę.</p>
      )}
    </div>
  )
}
