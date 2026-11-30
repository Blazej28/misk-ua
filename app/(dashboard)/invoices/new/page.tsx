'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { InvoicingModeNotice } from '@/components/company/invoicing-mode-notice'
import { InvoiceEditor } from '@/components/invoicing/invoice-editor'
import { ProtocolUploadButton } from '@/components/invoicing/protocol-upload-button'
import { useCompanyFromQuery } from '@/lib/use-company-from-query'

function NewInvoice() {
  const { activeCompany } = useApp()
  const sp = useSearchParams()
  const { pending } = useCompanyFromQuery()
  const correctId = sp.get('korekta') ?? undefined
  const kind = sp.get('rodzaj') ?? undefined
  const fromAdvanceId = sp.get('zaliczka') ?? undefined
  const buyerNip = sp.get('nabywca') ?? undefined
  const offerId = sp.get('oferta') ?? undefined
  const copyId = sp.get('kopia') ?? undefined
  const copyFromKsef = sp.get('zrodlo') === 'ksef'
  if (!activeCompany || pending) {
    return <div className="p-6 text-center text-muted-foreground">{pending ? 'Przełączanie firmy…' : 'Wybierz firmę, aby wystawić fakturę.'}</div>
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <InvoicingModeNotice companyId={activeCompany.id} />
      {!correctId && !fromAdvanceId && !kind && !offerId && !copyId && <ProtocolUploadButton companyId={activeCompany.id} />}
      <InvoiceEditor
        key={correctId ?? fromAdvanceId ?? offerId ?? copyId ?? kind ?? buyerNip ?? 'new'}
        companyId={activeCompany.id}
        correctId={correctId}
        initialKind={kind}
        fromAdvanceId={fromAdvanceId}
        initialBuyerNip={buyerNip}
        fromOfferId={offerId}
        copyFromId={copyId}
        copyFromKsef={copyFromKsef}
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
