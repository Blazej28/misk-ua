'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { OfferEditor } from '@/components/invoicing/offer-editor'
import { docKindOf } from '@/lib/invoicing/offers'

function NewDoc() {
  const { activeCompany } = useApp()
  const sp = useSearchParams()
  return activeCompany ? <OfferEditor companyId={activeCompany.id} kind={docKindOf(sp.get('kind'))} /> : <p className="text-muted-foreground">Wybierz firmę.</p>
}

export default function NewOfferPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <Suspense fallback={null}>
        <NewDoc />
      </Suspense>
    </div>
  )
}
