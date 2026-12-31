'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ListOrdered } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NC_LINK, NC_T } from '@/lib/invoicing/numbering-check-texts'

interface Summary {
  checked_at: string
  gaps: number
  duplicates: number
  possible: number
}

/** Karta na liście faktur sprzedaży: wynik ostatniej kontroli numeracji, gdy są luki albo duplikaty. */
export function NumberingCheckCard({ companyId }: { companyId: string }) {
  const [s, setS] = useState<Summary | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`/api/invoicing/numbering-check?company_id=${encodeURIComponent(companyId)}&summary=1`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => alive && setS(j?.summary ?? null))
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [companyId])
  if (!s || s.gaps + s.duplicates + s.possible === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm dark:bg-amber-950/30">
      <ListOrdered className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
      <div className="min-w-0 flex-1">
        <span className="font-medium">{NC_T.cardTitle}: </span>
        <span>{NC_T.cardSummary(s.gaps, s.duplicates, s.possible)}</span>
      </div>
      <Button size="sm" variant="outline" asChild>
        <Link href={NC_LINK}>{NC_T.cardOpen}</Link>
      </Button>
    </div>
  )
}
