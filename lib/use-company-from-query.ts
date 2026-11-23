'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'

/** ?firma=<id> w adresie przełącza aktywną firmę (np. link z panelu superadmina do firmy VTask). */
export function useCompanyFromQuery() {
  const sp = useSearchParams()
  const { activeCompany, setActiveCompany, userCompanies } = useApp()
  const wanted = sp.get('firma')
  useEffect(() => {
    if (!wanted || activeCompany?.id === wanted) return
    const c = userCompanies.find(x => x.id === wanted)
    if (c) setActiveCompany(c)
  }, [wanted, activeCompany?.id, userCompanies, setActiveCompany])
  return { pending: !!wanted && activeCompany?.id !== wanted && userCompanies.some(x => x.id === wanted) }
}
