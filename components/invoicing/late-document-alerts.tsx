'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Siren, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

interface LateAlert {
  id: string
  kind: 'sale' | 'purchase'
  doc_label: string
  month: string
  reasons: { code: string; label: string }[]
  vat_delta: number | string
  revenue_delta: number | string
  cost_delta: number | string
  tax_delta: number | string
  tax_label: string | null
  options: { key: 'correction' | 'current_period' | 'declaration' | 'none'; title: string; text: string }[]
  created_at: string
}

const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`
const zl = (v: number | string) => {
  const n = Number(v)
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
}

/**
 * Alarm: dokument zatwierdzony za okres już rozliczony (zamknięty miesiąc, JPK, podatki wysłane, termin minął).
 * Pokazuje okres, wpływ na VAT / PIT / CIT (szacunek) i opcje. Decyzję wybiera księgowa – zapisujemy ją przy alarmie.
 */
export function LateDocumentAlerts({ companyId, kind }: { companyId: string; kind: 'sale' | 'purchase' }) {
  const [alerts, setAlerts] = useState<LateAlert[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/documents/late-alerts?companyId=${encodeURIComponent(companyId)}`, {
        cache: 'no-store',
      })
      if (!res.ok) return setAlerts([])
      const j = (await res.json()) as { alerts: LateAlert[] }
      setAlerts((j.alerts ?? []).filter(a => a.kind === kind))
    } catch {
      setAlerts([])
    }
  }, [companyId, kind])
  useEffect(() => {
    load()
  }, [load])

  const decide = async (a: LateAlert, decision: LateAlert['options'][number]['key']) => {
    setBusy(`${a.id}:${decision}`)
    try {
      const res = await fetch('/api/documents/late-alerts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, id: a.id, decision, note: notes[a.id] ?? null }),
      })
      const j = (await res.json().catch(() => ({}))) as { error?: string; label?: string }
      if (!res.ok) return toast.error(j.error ?? 'Nie udało się zapisać decyzji')
      toast.success(`Zapisano decyzję: ${j.label ?? ''}`)
      setAlerts(xs => xs.filter(x => x.id !== a.id))
    } finally {
      setBusy(null)
    }
  }

  if (!alerts.length) return null
  return (
    <div role="alert" className="mb-6 space-y-3 rounded-lg border-2 border-destructive/60 bg-destructive/5 p-4">
      <h3 className="flex items-center gap-2 font-semibold text-destructive">
        <Siren className="h-5 w-5" />
        Dokumenty za rozliczone okresy – trzeba zdecydować ({alerts.length})
      </h3>
      {alerts.map(a => (
        <div key={a.id} className="rounded-md border bg-background p-3 text-sm">
          <div className="font-medium">
            {a.doc_label} → okres {monthLabel(a.month)}
          </div>
          <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">
            {a.reasons.map(r => (
              <li key={r.code}>{r.label}</li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
            <span>
              VAT do zapłaty: <b>{zl(a.vat_delta)}</b>
            </span>
            {Number(a.revenue_delta) !== 0 && <span>Przychód: {zl(a.revenue_delta)}</span>}
            {Number(a.cost_delta) !== 0 && <span>Koszty: {zl(a.cost_delta)}</span>}
            <span>
              {a.tax_label ?? 'Podatek'}: <b>{zl(a.tax_delta)}</b>{' '}
              <span className="text-xs text-muted-foreground">(szacunek)</span>
            </span>
          </div>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {a.options.map(o => (
              <div key={o.key} className="rounded border p-2">
                <div className="font-medium">{o.title}</div>
                <p className="mt-1 text-xs text-muted-foreground">{o.text}</p>
                <Button size="sm" variant="outline" className="mt-2" disabled={!!busy} onClick={() => decide(a, o.key)}>
                  {busy === `${a.id}:${o.key}` && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                  Wybieram tę opcję
                </Button>
              </div>
            ))}
          </div>
          <Textarea
            className="mt-2"
            rows={2}
            placeholder="Notatka do decyzji (opcjonalnie), np. „korekta złożona 5.12”"
            value={notes[a.id] ?? ''}
            onChange={e => setNotes(n => ({ ...n, [a.id]: e.target.value }))}
          />
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Aplikacja nie podejmuje decyzji podatkowej: wylicza różnicę i opisuje możliwości. Wybór zapisuje się przy
        dokumencie, a alarm znika z listy.
      </p>
    </div>
  )
}
