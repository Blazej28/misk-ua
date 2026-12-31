'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { OwnCostPage } from '@/components/own-cost/own-cost-page'

/** Panel superadmina → „Koszt własny MiSK”: koszty usług i każdej firmy, ustawienia (Supabase, inne koszty). */
export default function NimdaOwnCostPage() {
  return (
    <div>
      <div className="mx-auto max-w-6xl px-4 pt-4">
        <Link href="/nimda" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
          <ArrowLeft className="h-4 w-4" /> Panel
        </Link>
      </div>
      <OwnCostPage companyId={null} />
    </div>
  )
}
