'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { isLeavingDocument, leaveDocument, openDocument } from '@/lib/left-document'

/**
 * Dokument (faktura, projekt, pracownik, karta produktu…) zawsze należy do jednej firmy. Gdy otwieramy go z linku
 * (np. z WhatsAppa, powiadomienia albo wyszukiwarki), a aktywna jest inna firma, przełączamy
 * aktywną firmę na właściciela dokumentu. Bez tego nagłówek pokazywał np. KUPCY,
 * a na ekranie była faktura Malowania Wnętrz.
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
    if (!companyId || done.current === companyId) return
    // Dokument otwarty od razu we właściwej firmie: późniejsza zmiana firmy w nagłówku to decyzja użytkownika
    if (activeCompany?.id === companyId) {
      done.current = companyId
      return
    }
    // Karta zamontowana ponownie w trakcie zmiany firmy przez użytkownika: zamykamy ją, zamiast cofać jego wybór
    if (activeCompany && isLeavingDocument(window.location.pathname, companyId)) {
      done.current = companyId
      router.replace(leaveTo)
      return
    }
    const c = userCompanies.find(x => x.id === companyId)
    if (!c) return
    done.current = companyId
    setActiveCompany(c)
    toast.info(`Przełączono na firmę ${c.name}, bo ten dokument należy do niej.`)
  }, [companyId, activeCompany, userCompanies, setActiveCompany, leaveTo, router])
  // Przełączenie firmy w nagłówku na innej stronie dokumentu: zamykamy dokument
  useEffect(() => {
    const now = activeCompany?.id ?? null
    const was = prev.current
    prev.current = now
    if (companyId && now === companyId) openDocument(window.location.pathname, companyId)
    if (companyId && was === companyId && now && now !== companyId) {
      leaveDocument(window.location.pathname, companyId)
      router.replace(leaveTo)
    }
  }, [activeCompany?.id, companyId, leaveTo, router])
  // Firma spoza listy w nagłówku (np. inny tryb pracy) nie da się przełączyć – strona zostaje, dostęp sprawdza serwer
  const known = userCompanies.some(c => c.id === companyId)
  return { mismatch: !!companyId && !!activeCompany && activeCompany.id !== companyId && known }
}

/** Firma, do której należy wczytany rekord (company_id z odpowiedzi API). */
export const recordCompany = (record: unknown): string | null =>
  (record as { company_id?: string | null } | null | undefined)?.company_id ?? null
