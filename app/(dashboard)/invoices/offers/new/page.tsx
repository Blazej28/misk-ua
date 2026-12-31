'use client'

import { Suspense } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { OfferEditor } from '@/components/invoicing/offer-editor'
import { docKindOf } from '@/lib/invoicing/offers'

function NewDoc() {
  const { activeCompany } = useApp()
  const sp = useSearchParams()
  // /invoices/wz/new: nowa WZ (osobny moduł), /invoices/offers/new?kind=…: oferta albo inny rodzaj
  const kind = usePathname().startsWith('/invoices/wz') ? 'delivery' : docKindOf(sp.get('kind'))
  return activeCompany ? (
    <OfferEditor companyId={activeCompany.id} kind={kind} />
  ) : (
    <p className="text-muted-foreground">Wybierz firmę.</p>
  )
}

export default function NewOfferPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <Suspense fallback={null}>
        <NewDoc />
      </Suspense>
    </div>
  )
}
