'use client'

import { InvoicingContextBanner } from '@/components/office/invoicing-context-banner'
import { OfficeServiceSummary } from '@/components/office/office-service-summary'
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { isInvoiceSource } from '@/lib/modules/invoice-source'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'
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
  // ?oferta=<id> albo ?wz=<id>,<id>… (faktura z jednej lub kilku WZ)
  const offerId = sp.get('oferta') ?? sp.get('wz') ?? undefined
  const copyId = sp.get('kopia') ?? undefined
  // ?zrodlo=ksef – kopia albo korekta faktury sprzedaży pobranej z KSeF
  const fromKsef = sp.get('zrodlo') === 'ksef'
  const nipFix = sp.get('blad') === 'nip'
  const replaceBuyer = sp.get('nowy_nabywca') === '1'
  // ?przechowalnia=<id>,<id> – faktura z opłat Przechowalni opon
  const tireCharges = sp.get('przechowalnia') ?? undefined
  // Faktura z modułu branżowego, np. ?modul=zlecenia&ids=<id zlecenia>
  const source = sp.get('modul')
  const moduleIds = sp.get('ids') ?? ''
  const fromModule = isInvoiceSource(source) && moduleIds ? { source, ids: moduleIds } : undefined
  // ?uslugi=<firma klienta>&okres=YYYY-MM – faktura biura za obsługę klienta (Fakturowanie biura)
  const serviceClient = sp.get('uslugi') ?? undefined
  const serviceMonth = sp.get('okres') ?? undefined
  // Zatwierdzony czas z licznika zmienia pozycje, więc edytor wczytuje je od nowa
  const [serviceVersion, setServiceVersion] = useState(0)
  if (!activeCompany || pending) {
    return (
      <div className="p-6 text-center text-muted-foreground">
        {pending ? 'Przełączanie firmy…' : 'Wybierz firmę, aby wystawić fakturę.'}
      </div>
    )
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <InvoicingContextBanner />
      {KSEF_ENABLED && <InvoicingModeNotice companyId={activeCompany.id} />}
      {serviceClient && (
        <OfficeServiceSummary
          officeId={activeCompany.id}
          clientId={serviceClient}
          month={serviceMonth}
          onApproved={() => setServiceVersion(v => v + 1)}
        />
      )}
      {!correctId &&
        !fromAdvanceId &&
        !kind &&
        !offerId &&
        !copyId &&
        !tireCharges &&
        !fromModule &&
        !serviceClient && <ProtocolUploadButton companyId={activeCompany.id} />}
      {replaceBuyer && copyId && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          Nowa faktura w miejsce faktury z błędnym NIP nabywcy. Pozycje, data sprzedaży i kurs są jak w oryginale, więc
          VAT trafi do tego samego okresu. Wpisz prawidłowy NIP nabywcy (dane pobiorą się z rejestru) i wystaw fakturę.
        </div>
      )}
      <InvoiceEditor
        key={`${activeCompany.id}-${correctId ?? fromAdvanceId ?? offerId ?? copyId ?? tireCharges ?? fromModule?.ids ?? (serviceClient ? `uslugi-${serviceClient}-${serviceMonth ?? ''}-${serviceVersion}` : undefined) ?? kind ?? buyerNip ?? 'new'}${nipFix ? '-nip' : ''}${replaceBuyer ? '-nabywca' : ''}`}
        companyId={activeCompany.id}
        correctId={correctId}
        initialKind={kind}
        fromAdvanceId={fromAdvanceId}
        initialBuyerNip={buyerNip}
        fromOfferId={offerId}
        copyFromId={copyId}
        copyFromKsef={fromKsef}
        correctFromKsef={fromKsef}
        nipFix={nipFix}
        replaceBuyer={replaceBuyer}
        fromTireChargeIds={tireCharges}
        fromModule={fromModule}
        fromOfficeService={serviceClient ? { clientId: serviceClient, month: serviceMonth } : undefined}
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
