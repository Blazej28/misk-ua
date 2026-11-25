'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'

/**
 * Dokument (faktura, faktura z KSeF) zawsze należy do jednej firmy. Gdy otwieramy go z linku
 * (np. z WhatsAppa, powiadomienia albo wyszukiwarki), a aktywna jest inna firma, przełączamy
 * aktywną firmę na właściciela dokumentu. Bez tego nagłówek pokazywał np. FACHOWCY,
 * a na ekranie była faktura Dopieszczania Wnętrz.
 */
export function useFollowCompany(companyId: string | null | undefined) {
  const { activeCompany, setActiveCompany, userCompanies } = useApp()
  const done = useRef<string | null>(null)
  useEffect(() => {
    if (!companyId || activeCompany?.id === companyId || done.current === companyId) return
    const c = userCompanies.find(x => x.id === companyId)
    if (!c) return
    done.current = companyId
    setActiveCompany(c)
    toast.info(`Przełączono na firmę ${c.name}, bo ten dokument należy do niej.`)
  }, [companyId, activeCompany?.id, userCompanies, setActiveCompany])
  return { mismatch: !!companyId && !!activeCompany && activeCompany.id !== companyId }
}
