'use client'

import Link from 'next/link'
import { Building2, Receipt } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useOfficeCompany } from '@/lib/office/use-office-company'

/**
 * Pasek nad fakturami w Trybie księgowej: czyje to faktury. W firmie klienta – faktury klienta, które
 * księgowa wystawia w jego imieniu; faktury biura dla klientów są w Panel biura → „Fakturowanie biura”.
 */
export function InvoicingContextBanner() {
  const { viewMode, activeCompany } = useApp()
  const office = useOfficeCompany()
  if (viewMode !== 'accountant' || !activeCompany) return null
  const isOffice = !!office.office && office.office.id === activeCompany.id
  return (
    <div
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-sm ${isOffice ? 'border-sky-500/40 bg-sky-500/5' : 'border-amber-500/40 bg-amber-500/5'}`}
    >
      <Building2 className="h-4 w-4 shrink-0" />
      {isOffice ? (
        <span>
          Це рахунки <b>вашого бюро</b> ({activeCompany.name}).
        </span>
      ) : (
        <span>
          Рахунки компанії клієнта <b>{activeCompany.name}</b> – ви виставляєте їх від її імені, з її нумерацією та
          даними.
        </span>
      )}
      <Link href="/biuro/faktury" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
        <Receipt className="h-3.5 w-3.5" /> Рахунки бюро для клієнтів: Панель бюро → Рахунки бюро
      </Link>
    </div>
  )
}
