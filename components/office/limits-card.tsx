'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Gauge } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { LEVEL_LABEL, type LimitCheck, type LimitLevel } from '@/lib/office/limits'

const pln = (v: number) => `${Math.round(v).toLocaleString('pl-PL')} zł`
const BAR: Record<LimitLevel, string> = { ok: 'bg-emerald-500', near: 'bg-amber-500', over: 'bg-red-600' }
const BADGE: Record<LimitLevel, string> = {
  ok: 'border-emerald-300 text-emerald-700',
  near: 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30',
  over: 'border-red-300 bg-red-50 text-red-700 dark:bg-red-950/30',
}

/** Pasek wykorzystania jednego limitu z prognozą. */
export function LimitBar({ check }: { check: LimitCheck }) {
  return (
    <div className="space-y-1" title={`${check.consequence}\nPodstawa: ${check.basis}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">{check.label}</span>
        <span className="text-xs text-muted-foreground">
          {pln(check.used)} z {pln(check.limit)} ({String(check.pct).replace('.', ',')}%)
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${BAR[check.level]}`} style={{ width: `${Math.min(100, check.pct)}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline" className={BADGE[check.level]}>{LEVEL_LABEL[check.level]}</Badge>
        {check.projected > check.used && <span>prognoza na koniec roku: {pln(check.projected)}</span>}
      </div>
      {check.level !== 'ok' && <p className="text-xs text-muted-foreground">{check.consequence}</p>}
    </div>
  )
}

interface OfficeRow { company_id: string; name: string; nip: string | null; revenue: number; checks: LimitCheck[] }

/** Panel księgowej: klienci blisko limitów rocznych (zwolnienie z VAT, ryczałt, pełne księgi). */
export function OfficeLimitsCard() {
  const [data, setData] = useState<{ year: number; ready: boolean; clients: OfficeRow[] } | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => {
    fetch('/api/office/limits', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => setData(null))
  }, [])
  if (!data) return null
  if (!data.ready) return null
  const risky = data.clients.filter(c => c.checks.some(k => k.level !== 'ok'))
  const shown = all ? data.clients : risky
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Gauge className="h-5 w-5" /> Limity roczne klientów {data.year}</CardTitle>
        <CardDescription>
          Sprzedaż netto od 1 stycznia wobec limitów: zwolnienie z VAT (240 000 zł), ryczałt (2 mln euro) i KPiR (2,5 mln euro – powyżej pełne księgi). Pokazujemy klientów od 80% limitu albo z prognozą przekroczenia do końca roku.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Żaden klient nie zbliża się do limitów rocznych.</p>
        ) : (
          shown.map(c => (
            <div key={c.company_id} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/companies/${c.company_id}`} className="font-medium hover:underline">{c.name}</Link>
                {c.nip && <span className="text-xs text-muted-foreground">NIP {c.nip}</span>}
              </div>
              {c.checks.map(k => <LimitBar key={k.key} check={k} />)}
            </div>
          ))
        )}
        {data.clients.length > risky.length && (
          <button type="button" className="text-sm text-primary hover:underline" onClick={() => setAll(v => !v)}>
            {all ? 'Pokaż tylko blisko limitu' : `Pokaż wszystkich klientów z limitami (${data.clients.length})`}
          </button>
        )}
      </CardContent>
    </Card>
  )
}

/** Panel klienta: limity roczne własnej firmy. Nic nie pokazuje, gdy żaden limit nie dotyczy firmy. */
export function ClientLimitsCard({ companyId }: { companyId: string }) {
  const [data, setData] = useState<{ year: number; ready: boolean; checks: LimitCheck[] } | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    setLoading(true)
    fetch(`/api/client/limits?company_id=${companyId}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false))
  }, [companyId])
  if (loading) return null
  if (!data?.ready || !data.checks.length) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><Gauge className="h-4 w-4" /> Limity w {data.year} r.</CardTitle>
        <CardDescription>Sprzedaż netto od 1 stycznia (faktury i kasa fiskalna). Wartości orientacyjne – szczegóły ustali księgowa.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.checks.map(k => <LimitBar key={k.key} check={k} />)}
      </CardContent>
    </Card>
  )
}
