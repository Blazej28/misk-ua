'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { PersonOverlapsPanel } from '@/components/hr/person-overlaps'

/** Kadry → „Te same osoby: Kadry i faktury” – osoby z Kadr, które wystawiają firmie faktury, i duplikaty osób. */
function Inner() {
  const { activeCompany } = useApp()
  const focusId = useSearchParams().get('id')
  if (!activeCompany?.id) return null
  return <PersonOverlapsPanel key={activeCompany.id} companyId={activeCompany.id} focusId={focusId} />
}

export default function PersonOverlapsPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  )
}
