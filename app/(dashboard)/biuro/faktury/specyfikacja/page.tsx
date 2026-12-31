'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { BillingSpecScreen } from '@/components/office/billing-spec'
import { useApp } from '@/lib/context'
import { useFeature } from '@/lib/feature-flags/client'
import { useOfficeCompany } from '@/lib/office/use-office-company'

/** /biuro/faktury/specyfikacja?klient=<firma klienta>&okres=RRRR-MM&usluga=<cennik> (flaga office_billing_v2). */
function Specification() {
  const router = useRouter()
  const sp = useSearchParams()
  const { userCompanies, setActiveCompany } = useApp()
  const { on } = useFeature('office_billing_v2')
  const { office, loading } = useOfficeCompany()
  const client = userCompanies.find(c => c.id === sp?.get('klient'))

  if (loading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
  if (!on || !office || !client || office.id === client.id)
    return (
      <div className="space-y-2">
        <p>
          {!on
            ? 'Specyfikacja faktury nie jest włączona na tym koncie.'
            : !office
              ? 'Wybierz firmę biura w Fakturowaniu biura.'
              : !client
                ? 'Nie znaleziono tego klienta wśród Twoich firm.'
                : 'Ta firma jest ustawiona jako Twoje biuro. Biuro nie wystawia faktury samo sobie – zmień firmę biura w Fakturowaniu biura.'}
        </p>
        <Link href="/biuro/faktury" className="text-primary hover:underline">
          Fakturowanie biura
        </Link>
      </div>
    )
  return (
    <BillingSpecScreen
      office={office}
      client={{ id: client.id, name: client.name, nip: client.nip ?? null }}
      month={sp?.get('okres') ?? null}
      service={sp?.get('usluga') ?? null}
      onNavigate={({ month, service }) => {
        const q = new URLSearchParams({ klient: client.id, okres: month })
        if (service) q.set('usluga', service)
        router.replace(`/biuro/faktury/specyfikacja?${q}`)
      }}
      onOpenInvoice={id => {
        // Faktura należy do firmy biura, więc menu przełącza się na nią
        const c = userCompanies.find(x => x.id === office.id)
        if (c) setActiveCompany(c)
        router.push(`/invoices/sales/${id}`)
      }}
    />
  )
}

export default function SpecificationPage() {
  return (
    <Suspense fallback={null}>
      <Specification />
    </Suspense>
  )
}
