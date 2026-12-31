'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Gauge } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { LEVEL_LABEL, type LimitCheck, type LimitLevel } from '@/lib/office/limits'
import { LimitSettingsButton } from '@/components/office/limit-settings'

const pln = (v: number) => `${Math.round(v).toLocaleString(APP_LOCALE)} грн`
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
        <span className="font-medium">
          {check.label}
          {check.custom && <span className="ml-1 text-xs font-normal text-muted-foreground">(kwota z ustawień)</span>}
        </span>
        <span className="text-xs text-muted-foreground" title={check.measure}>
          {pln(check.used)} z {pln(check.limit)} ({String(check.pct).replace('.', ',')}%)
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${BAR[check.level]}`} style={{ width: `${Math.min(100, check.pct)}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline" className={BADGE[check.level]}>
          {LEVEL_LABEL[check.level]}
        </Badge>
        {check.projected > check.used && <span>prognoza na koniec roku: {pln(check.projected)}</span>}
      </div>
      {check.level !== 'ok' && <p className="text-xs text-muted-foreground">{check.consequence}</p>}
    </div>
  )
}

interface OfficeRow {
  company_id: string
  name: string
  nip: string | null
  revenue: number
  checks: LimitCheck[]
}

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
        <CardTitle className="flex items-center gap-2 text-lg">
          <Gauge className="h-5 w-5" /> Limity roczne klientów {data.year}
        </CardTitle>
        <CardDescription>
          Sprzedaż od 1 stycznia wobec limitów klienta: rejestracja płatnika ПДВ (1 000 000 грн) i limit przychodu grupy
          єдиного податку. Pokazujemy klientów od 80% limitu albo z prognozą przekroczenia do końca roku; progi klienta
          zmienisz na jego karcie („Ustaw progi”).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Żaden klient nie zbliża się do limitów rocznych.</p>
        ) : (
          shown.map(c => (
            <div key={c.company_id} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/companies/${c.company_id}`} className="font-medium hover:underline">
                  {c.name}
                </Link>
                {c.nip && <span className="text-xs text-muted-foreground">NIP {c.nip}</span>}
              </div>
              {c.checks.map(k => (
                <LimitBar key={k.key} check={k} />
              ))}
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
export function ClientLimitsCard({ companyId, alwaysShow = false }: { companyId: string; alwaysShow?: boolean }) {
  const [data, setData] = useState<{ year: number; ready: boolean; checks: LimitCheck[] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    setLoading(true)
    fetch(`/api/client/limits?company_id=${companyId}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false))
  }, [companyId, reload])
  if (loading && !data) return null
  if (!data?.ready) return null
  if (!data.checks.length && !alwaysShow) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Gauge className="h-4 w-4" /> Limity w {data.year} r.
          </CardTitle>
          <LimitSettingsButton companyId={companyId} onSaved={() => setReload(v => v + 1)} />
        </div>
        <CardDescription>
          Sprzedaż od 1 stycznia (faktury i kasa fiskalna). Limity program dobiera sam do formy firmy; „Ustaw progi”
          pozwala je zmienić. Wartości orientacyjne – szczegóły ustali księgowa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.checks.length ? (
          data.checks.map(k => <LimitBar key={k.key} check={k} />)
        ) : (
          <p className="text-sm text-muted-foreground">
            Żaden limit roczny nie dotyczy tej firmy. Możesz go włączyć w „Ustaw progi”.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/** Limity pilnowane dyskretnie na Panelu klienta (bez dużej karty): zwolnienie z VAT i mały podatnik. */
const DISCREET_KEYS = new Set(['vat', 'maly'])
const DISCREET_BAR: Record<LimitLevel, string> = {
  ok: 'bg-white/35',
  near: 'bg-[oklch(0.80_0.15_75)]',
  over: 'bg-[oklch(0.68_0.20_25)]',
}

/**
 * Jedna cicha linijka pod kafelkami miesiąca, np. „Limit zwolnienia z VAT 2026: 48 200 z 240 000 zł”.
 * W normie jest szara i mała; wyraźne ostrzeżenie (kolor i opis, co zrobić) dopiero blisko limitu albo po przekroczeniu.
 * Inne limity (kasa, ryczałt, KPiR…) pojawiają się tu tylko, gdy są blisko progu.
 */
export function DiscreetLimits({ companyId }: { companyId: string }) {
  const [data, setData] = useState<{ year: number; ready: boolean; checks: LimitCheck[] } | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`/api/client/limits?company_id=${companyId}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => alive && setData(d))
      .catch(() => alive && setData(null))
    return () => {
      alive = false
    }
  }, [companyId])
  const checks = (data?.ready ? data.checks : []).filter(c => DISCREET_KEYS.has(c.key) || c.level !== 'ok')
  if (!checks.length) return null
  return (
    <div className="mt-3 space-y-1.5">
      {checks.map(c => {
        const label = c.key === 'vat' ? `Limit zwolnienia z VAT ${data!.year}` : c.label
        const warn = c.level !== 'ok'
        return (
          <div
            key={c.key}
            className="text-[11px] leading-snug"
            title={`${c.measure} od 1 stycznia. ${c.consequence}\nPodstawa: ${c.basis}`}
          >
            <div
              className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${warn ? 'text-white/85' : 'text-white/55'}`}
            >
              <span>{label}:</span>
              <span className="tabular-nums">
                {pln(c.used)} z {pln(c.limit)}
              </span>
              <span className="inline-block h-1 w-16 overflow-hidden rounded-full bg-white/10 align-middle">
                <span
                  className={`block h-full ${DISCREET_BAR[c.level]}`}
                  style={{ width: `${Math.min(100, c.pct)}%` }}
                />
              </span>
              {warn && (
                <span
                  className={
                    c.level === 'over'
                      ? 'font-semibold text-[oklch(0.78_0.17_25)]'
                      : 'font-semibold text-[oklch(0.85_0.15_75)]'
                  }
                >
                  {LEVEL_LABEL[c.level]}
                  {c.projected > c.used && c.level === 'near' ? ` · prognoza ${pln(c.projected)}` : ''}
                </span>
              )}
            </div>
            {warn && <p className="mt-0.5 text-white/60">{c.consequence}</p>}
          </div>
        )
      })}
    </div>
  )
}
