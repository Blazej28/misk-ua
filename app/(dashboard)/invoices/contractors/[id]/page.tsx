'use client'

import { Suspense, use, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Loader2, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ContractorComm } from '@/components/client-comm/contractor-comm'
import { ContractorPaymentTerms } from '@/components/invoicing/contractor-payment-terms'
import { useApp } from '@/lib/context'
import { CC_T, fmtMoney } from '@/lib/client-comm/texts'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'
import type { ContractorRow } from '@/app/api/invoicing/contractors/route'

/** Kartoteka kontrahenta: dane z dokumentów (+ „Opcje dodatkowe”: termin płatności wg umowy) + zakładka „Komunikacja” (28B). Klucz = ten sam co na liście (nip:/tax:/name:). */
function Card_({ id }: { id: string }) {
  const key = decodeURIComponent(id)
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const sp = useSearchParams()
  const router = useRouter()
  const tab = CLIENT_COMM_ENABLED && sp.get('tab') === 'komunikacja' ? 'komunikacja' : 'dane'
  const [row, setRow] = useState<ContractorRow | null | undefined>(undefined)

  useEffect(() => {
    if (!cid) return
    setRow(undefined)
    fetch(`/api/invoicing/contractors?company_id=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { contractors: [] }))
      .then(j => setRow((j.contractors as ContractorRow[]).find(c => c.key === key) ?? null))
      .catch(() => setRow(null))
  }, [cid, key])

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">{CC_T.chooseCompany}</p>
  // Klient spoza dokumentów (np. pierwszy kontakt z numeru telefonu) – sama komunikacja
  const name = row?.name ?? (key.startsWith('phone:') ? key.slice(6) : key.replace(/^(nip|tax|name):/, ''))
  return (
    <div className="space-y-4 p-4 md:p-6">
      <Link
        href="/invoices/contractors"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> {CC_T.card.back}
      </Link>
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <Users className="h-6 w-6" /> {name}
      </h1>
      {row === undefined ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Tabs
          value={tab}
          onValueChange={v =>
            router.replace(
              `/invoices/contractors/${encodeURIComponent(key)}${v === 'komunikacja' ? '?tab=komunikacja' : ''}`,
            )
          }
        >
          <TabsList>
            <TabsTrigger value="dane">{CC_T.card.tabData}</TabsTrigger>
            <TabsTrigger value="komunikacja">{CC_T.card.tabComm}</TabsTrigger>
          </TabsList>
          <TabsContent value="dane">
            <Card>
              <CardContent className="space-y-2 pt-6 text-sm">
                {!row && <p className="text-muted-foreground">{CC_T.card.notFound}</p>}
                {row && (
                  <>
                    <p>
                      {row.nip ? `${CC_T.card.taxId} ${row.nip}` : row.tax_id ? `ID ${row.tax_id}` : ''}
                      {row.address || row.city ? ` · ${[row.address, row.city].filter(Boolean).join(' ')}` : ''}
                      {row.email ? ` · ${row.email}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {row.sales > 0 && (
                        <Badge variant="outline" className="font-normal">
                          {CC_T.card.invoicesSales}: {row.sales} · {fmtMoney(row.sales_gross)}
                        </Badge>
                      )}
                      {row.purchases > 0 && (
                        <Badge variant="outline" className="font-normal">
                          {CC_T.card.invoicesPurchases}: {row.purchases} · {fmtMoney(row.purchases_gross)}
                        </Badge>
                      )}
                      {row.last_date && (
                        <Badge variant="outline" className="font-normal">
                          {CC_T.card.lastDoc}: {row.last_date}
                        </Badge>
                      )}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
            {row && (
              <div className="mt-3">
                <ContractorPaymentTerms cid={cid} contractorKey={key} contractorName={name} />
              </div>
            )}
          </TabsContent>
          {CLIENT_COMM_ENABLED && (
            <TabsContent value="komunikacja">
              <ContractorComm cid={cid} contractorKey={key} contractorName={name} defaultEmail={row?.email ?? null} />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  )
}

export default function ContractorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return (
    <Suspense fallback={null}>
      <Card_ id={id} />
    </Suspense>
  )
}
