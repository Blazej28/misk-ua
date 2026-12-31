'use client'

import { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useApp } from '@/lib/context'
import { SummaryView } from '@/components/podsumowanie/summary-view'
import type { SummaryInput } from '@/lib/podsumowanie/core'

/** Podsumowanie miesiąca do druku / PDF (/podsumowanie-miesiaca?month=RRRR-MM&company=…; link z wiadomości do klienta). */
export default function PodsumowanieMiesiacaPage() {
  const { activeCompany, userCompanies, setActiveCompany } = useApp()
  const [month, setMonth] = useState<string | null>(null)
  const [s, setS] = useState<SummaryInput | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const m = p.get('month')
    setMonth(m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null)
    const want = p.get('company')
    if (want && activeCompany?.id !== want) {
      const c = userCompanies.find(x => x.id === want)
      if (c) setActiveCompany(c)
    }
  }, [activeCompany?.id, userCompanies, setActiveCompany])

  const cid = activeCompany?.id
  useEffect(() => {
    if (!cid || !month) return
    setS(null)
    setError(null)
    fetch(`/api/closing/summary?company_id=${encodeURIComponent(cid)}&month=${month}`, { cache: 'no-store' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać podsumowania')
        setS(d.summary)
      })
      .catch(e => setError((e as Error).message))
  }, [cid, month])

  if (!month) return <div className="p-6 text-sm text-muted-foreground">Brak miesiąca w linku.</div>
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex justify-end print:hidden">
        <Button onClick={() => window.print()} disabled={!s}>
          <Printer className="mr-2 h-4 w-4" /> Drukuj / zapisz jako PDF
        </Button>
      </div>
      <Card className="print:border-0 print:shadow-none">
        <CardContent className="p-6">
          {error ? (
            <div className="text-sm text-destructive">{error}</div>
          ) : s ? (
            <SummaryView s={s} />
          ) : (
            <div className="text-sm text-muted-foreground">Wczytuję…</div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
