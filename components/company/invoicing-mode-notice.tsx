'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Info } from 'lucide-react'

/** Informacja na formularzu faktury, gdy ktoś wybrał, że firma fakturuje w innym programie (sama wartość domyślna to za mało). */
export function InvoicingModeNotice({ companyId }: { companyId: string }) {
  const [external, setExternal] = useState(false)

  useEffect(() => {
    let off = false
    fetch(`/api/companies/${companyId}/invoicing-mode`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => !off && setExternal(!!j?.invoicing_mode_changed_at && j.invoicing_mode === 'external'))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [companyId])

  if (!external) return null
  return (
    <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
      <p>
        Ta firma jest oznaczona jako fakturująca w innym programie, więc jej sprzedaż pobieramy z KSeF. Jeśli ma
        wystawiać faktury tutaj, zmień to w{' '}
        <Link href={`/companies/${companyId}#ksef`} className="font-medium text-primary hover:underline">
          karcie klienta
        </Link>
        .
      </p>
    </div>
  )
}
