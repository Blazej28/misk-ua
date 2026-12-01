'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'

/**
 * Dokument (faktura, faktura z KSeF) zawsze należy do jednej firmy. Gdy otwieramy go z linku
 * (np. z WhatsAppa, powiadomienia albo wyszukiwarki), a aktywna jest inna firma, przełączamy
 * aktywną firmę na właściciela dokumentu. Bez tego nagłówek pokazywał np. FACHOWCY,
 * a na ekranie była faktura Dopieszczania Wnętrz.
 *
 * Gdy potem użytkownik sam przełączy firmę w nagłówku, dokument poprzedniej firmy znika:
 * wracamy na listę (leaveTo) już nowej firmy.
 */
export function useFollowCompany(companyId: string | null | undefined, leaveTo = '/invoices') {
  const { activeCompany, setActiveCompany, userCompanies } = useApp()
  const router = useRouter()
  const done = useRef<string | null>(null)
  const prev = useRef<string | null>(null)
  useEffect(() => {
    if (!companyId || activeCompany?.id === companyId || done.current === companyId) return
    const c = userCompanies.find(x => x.id === companyId)
    if (!c) return
    done.current = companyId
    setActiveCompany(c)
    toast.info(`Przełączono na firmę ${c.name}, bo ten dokument należy do niej.`)
  }, [companyId, activeCompany?.id, userCompanies, setActiveCompany])
  // Przełączenie firmy w nagłówku na innej stronie dokumentu: zamykamy dokument
  useEffect(() => {
    const now = activeCompany?.id ?? null
    const was = prev.current
    prev.current = now
    if (companyId && was === companyId && now && now !== companyId) router.replace(leaveTo)
  }, [activeCompany?.id, companyId, leaveTo, router])
  return { mismatch: !!companyId && !!activeCompany && activeCompany.id !== companyId }
}
