'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Circle, ClipboardCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'

interface Summary {
  have: number
  total: number
  percent: number
  next: string[]
}
const HIDE_KEY = (companyId: string) => `duties-card-hidden:${companyId}`

/** Panel klienta: postęp listy „BHP i obowiązki” i trzy pierwsze rzeczy do przygotowania. Tylko przez pierwszy
 * tydzień firmy w programie (CARD_DAYS), potem MiSKa odpowiada na pytania o obowiązki. */
export function DutiesCard({ companyId }: { companyId: string }) {
  const [data, setData] = useState<Summary | null>(null)
  useEffect(() => {
    let alive = true
    try {
      if (localStorage.getItem(HIDE_KEY(companyId)) === '1') return
    } catch {}
    fetch(`/api/bhp-i-obowiazki?skrot=1&company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => alive && setData(j))
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [companyId])

  if (!data?.next?.length) return null
  const hide = () => {
    setData(null)
    try {
      localStorage.setItem(HIDE_KEY(companyId), '1')
    } catch {}
  }
  return (
    <Card data-tour="duties-card">
      <CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <ClipboardCheck className="h-5 w-5 text-primary" /> BHP i obowiązki Twojej branży
          </h2>
          <button
            type="button"
            onClick={hide}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Ukryj BHP i obowiązki"
            title="Ukryj"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-3">
          <Progress value={data.percent} aria-label="Postęp" className="flex-1" />
          <span className="text-sm font-medium tabular-nums">{`${data.have} / ${data.total}`}</span>
        </div>
        <ul className="space-y-1.5 text-sm">
          {data.next.map(t => (
            <li key={t} className="flex items-start gap-2">
              <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
        <Button asChild size="sm" variant="outline">
          <Link href="/client/bhp-i-obowiazki">
            Otwórz listę <ArrowRight className="ml-1.5 h-4 w-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}
