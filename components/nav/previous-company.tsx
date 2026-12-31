'use client'

import { useEffect, useState } from 'react'
import { Undo2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useFeature } from '@/lib/feature-flags/client'
import { displayCompanyName } from '@/lib/company/display-name'
import { cn } from '@/lib/utils'

const EVENT = 'nav:previous-company'
const keyOf = (userId: string) => `misk_prev_company:${userId}`
type Saved = { current?: string; previous?: string }

function readSaved(userId: string): Saved {
  try {
    return JSON.parse(window.sessionStorage.getItem(keyOf(userId)) || '{}') as Saved
  } catch {
    return {}
  }
}

/**
 * Nowy układ: „Wróć do: [firma]” po przełączeniu firmy, w tej karcie przeglądarki. Zapamiętuje tylko zmianę zrobioną
 * w programie; sama nigdy nie przełącza firmy.
 */
export function PreviousCompanyTracker() {
  const { activeCompany, currentUser } = useApp()
  const userId = currentUser?.id
  const companyId = activeCompany?.id
  useEffect(() => {
    if (!userId || !companyId) return
    const s = readSaved(userId)
    if (s.current === companyId) return
    try {
      window.sessionStorage.setItem(keyOf(userId), JSON.stringify({ current: companyId, previous: s.current }))
    } catch {
      return
    }
    window.dispatchEvent(new Event(EVENT))
  }, [userId, companyId])
  return null
}

export function PreviousCompanyButton({ className }: { className?: string }) {
  const { activeCompany, currentUser, userCompanies, setActiveCompany } = useApp()
  const on = useFeature('workspace_v2').on
  const userId = currentUser?.id
  const [previous, setPrevious] = useState<string>()
  useEffect(() => {
    if (!userId) return
    const read = () => setPrevious(readSaved(userId).previous)
    read()
    window.addEventListener(EVENT, read)
    return () => window.removeEventListener(EVENT, read)
  }, [userId])
  const company = userCompanies.find(c => c.id === previous)
  if (!on || !company || company.id === activeCompany?.id) return null
  const name = displayCompanyName(company.name)
  const nip = company.nip ? ` · NIP ${company.nip}` : ''
  // Dwie firmy o tej samej nazwie rozróżnia dopiero NIP
  const twin = !!company.nip && displayCompanyName(activeCompany?.name ?? '') === name
  return (
    <button
      type="button"
      onClick={() => setActiveCompany(company)}
      title={`Wróć do: ${company.name}${nip}`}
      className={cn(
        'inline-flex min-h-9 max-w-[20rem] items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <Undo2 className="h-4 w-4 shrink-0" />
      <span className="truncate">Wróć do: {name}</span>
      {twin && <span className="shrink-0 tabular-nums">NIP {company.nip}</span>}
    </button>
  )
}
