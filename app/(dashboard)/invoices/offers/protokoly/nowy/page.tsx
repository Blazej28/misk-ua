'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'

/** /invoices/offers/protokoly/nowy?oferta=<id> — tworzy protokół z oferty i przechodzi do niego. */
function NewProtocol() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const offerId = useSearchParams().get('oferta')
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (!activeCompany || started.current) return
    started.current = true
    ;(async () => {
      try {
        // Ten sam protokół zamiast nowego przy powtórnym kliknięciu w ofercie
        if (offerId) {
          const ex = await api<{ protocols: { id: string }[] }>(
            `/api/invoicing/work-protocols?company_id=${activeCompany.id}&offer_id=${offerId}`,
          )
          if (ex.protocols[0]) return router.replace(`/invoices/offers/protokoly/${ex.protocols[0].id}`)
        }
        const r = await api<{ id: string }>('/api/invoicing/work-protocols', {
          method: 'POST',
          body: JSON.stringify({ company_id: activeCompany.id, offer_id: offerId }),
        })
        router.replace(`/invoices/offers/protokoly/${r.id}`)
      } catch (e) {
        setError((e as Error).message)
      }
    })()
  }, [activeCompany, offerId, router])

  return (
    <div className="flex items-center gap-2 p-8 text-muted-foreground">
      {error ? (
        <span className="text-destructive">{error}</span>
      ) : (
        <>
          <Loader2 className="h-4 w-4 animate-spin" /> Tworzenie protokołu…
        </>
      )}
    </div>
  )
}

export default function NewProtocolPage() {
  return (
    <Suspense>
      <NewProtocol />
    </Suspense>
  )
}
