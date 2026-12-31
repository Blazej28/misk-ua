'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NEED_SOURCE_LABEL, type NeedItem, type UpcomingRank } from '@/lib/onboarding/needs'
import type { ProposalGroup } from '@/lib/value-survey/core'

interface Data {
  companies: number
  interviewed: number
  ranking: (UpcomingRank & { companies: string[] })[]
  items: (NeedItem & { company: string | null })[]
  groups: { created_at: string; items_count: number; groups: ProposalGroup[]; model: string | null } | null
  groupsReady: boolean
}

const LOCALE = APP_LOCALE

/** Superadmin → Onboarding firm → „Potrzeby klientów”: ranking modułów „wkrótce” i potrzeb pogrupowanych przez AI. */
export function NeedsReport() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [grouping, setGrouping] = useState(false)
  const [open, setOpen] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/nimda/onboarding/needs', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok || !d.success) throw new Error(d?.error || 'Błąd')
      setData(d)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const byId = useMemo(() => new Map((data?.items ?? []).map(i => [i.id, i])), [data])

  const group = async () => {
    setGrouping(true)
    try {
      const r = await fetch('/api/nimda/onboarding/needs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'group' }),
      })
      const d = await r.json()
      if (!d.success) throw new Error(d.error || 'Błąd')
      setData(prev => (prev ? { ...prev, groups: d.groups } : prev))
      toast.success('Potrzeby pogrupowane')
    } catch (e) {
      toast.error(`Grupowanie AI nie powiodło się: ${(e as Error).message}`)
    } finally {
      setGrouping(false)
    }
  }

  if (error) return <p className="text-sm text-red-400">{error}</p>
  if (!data) return <Loader2 className="mx-auto h-6 w-6 animate-spin text-zinc-400" />

  const maxWanted = Math.max(1, ...data.ranking.map(r => Math.max(r.wanted, r.proposed)))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-400">
          Firm z onboardingiem: {data.companies}, z wywiadem: {data.interviewed}. Potrzeb do analizy:{' '}
          {data.items.length} (wywiad, „Czego jeszcze brakuje” i ankieta wartości).
        </p>
        <Button variant="outline" size="icon" onClick={load} aria-label="Odśwież">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-zinc-200">Moduły, o które prosili klienci</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-xs text-zinc-400">
            „Chcą” = firma zaznaczyła „Chcę ten moduł”. „Polecono” = MiSKa zaproponowała moduł firmie na podstawie opisu
            lub kodu PKD. „Już działa” = moduł jest w programie, można o nim napisać tym firmom.
          </p>
          {!data.ranking.length && <p className="text-sm text-zinc-400">Nikt jeszcze nie prosił o nowy moduł.</p>}
          <ol className="space-y-2 text-sm">
            {data.ranking.map((r, i) => (
              <li key={r.key} className="rounded border border-zinc-800 p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-white">
                    {i + 1}. {r.label}
                    {r.live && <span className="ml-2 text-xs font-normal text-emerald-400">już działa</span>}
                  </span>
                  <span className="text-xs text-zinc-400">
                    chcą: <strong className="text-white">{r.wanted}</strong> · polecono: {r.proposed}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded bg-zinc-800">
                  <div className="h-full bg-emerald-500" style={{ width: `${(r.wanted / maxWanted) * 100}%` }} />
                </div>
                {r.industries.length > 0 && (
                  <p className="mt-1 text-xs text-zinc-400">
                    Branże: {r.industries.map(x => `${x.label} (${x.count})`).join(', ')}
                  </p>
                )}
                {r.companies.length > 0 && <p className="text-xs text-zinc-400">Firmy: {r.companies.join(', ')}</p>}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-sm text-zinc-200">Ranking potrzeb klientów (grupy AI)</CardTitle>
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-700"
            onClick={group}
            disabled={grouping || !data.items.length || !data.groupsReady}
          >
            {grouping ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}{' '}
            Pogrupuj potrzeby (AI)
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {!data.groupsReady && (
            <p className="text-xs text-amber-400">
              Brak tabeli onboarding_need_groups: uruchom w Supabase skrypt 182-wywiad-potrzeby-klientow.sql.
            </p>
          )}
          <p className="text-xs text-zinc-400">
            {data.groups
              ? `Ostatnie grupowanie: ${new Date(data.groups.created_at).toLocaleString(LOCALE)} (${data.groups.items_count} potrzeb).`
              : 'Jeszcze nie grupowano.'}
            {data.groups && data.groups.items_count !== data.items.length && ' Są nowe potrzeby – pogrupuj ponownie.'}
          </p>
          {data.groups?.groups.length ? (
            <ol className="space-y-2 text-sm">
              {data.groups.groups.map((g, i) => {
                const items = g.ids.map(id => byId.get(id)).filter((x): x is Data['items'][number] => !!x)
                const companies = [...new Set(items.map(x => x.company).filter(Boolean))]
                return (
                  <li key={`${g.label}-${i}`} className="rounded border border-zinc-800 p-2">
                    <button type="button" className="w-full text-left" onClick={() => setOpen(open === i ? null : i)}>
                      <div className="flex justify-between gap-2">
                        <span className="font-medium text-white">
                          {i + 1}. {g.label}
                        </span>
                        <span className="shrink-0 text-xs text-zinc-400">
                          {g.users} firm/os. · {g.ids.length} wpisów
                        </span>
                      </div>
                      {g.summary && <p className="text-xs text-zinc-400">{g.summary}</p>}
                    </button>
                    {open === i ? (
                      <ul className="mt-2 space-y-1">
                        {items.map(x => (
                          <li key={x.id} className="border-l-2 border-zinc-700 pl-2 text-xs text-zinc-300">
                            {x.text}
                            <span className="block text-zinc-400">
                              {x.company ?? 'ankieta'} · {NEED_SOURCE_LABEL[x.source]}
                              {x.industry ? ` · ${x.industry}` : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      companies.length > 0 && (
                        <p className="mt-1 text-xs text-zinc-400">
                          Firmy: {companies.slice(0, 6).join(', ')}
                          {companies.length > 6 ? '…' : ''}
                        </p>
                      )
                    )}
                  </li>
                )
              })}
            </ol>
          ) : null}
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-zinc-200">Wszystkie zgłoszone potrzeby</CardTitle>
        </CardHeader>
        <CardContent>
          {data.items.length === 0 ? (
            <p className="text-sm text-zinc-400">Brak zgłoszeń.</p>
          ) : (
            <ul className="max-h-[480px] space-y-1 overflow-auto text-sm">
              {data.items.map(x => (
                <li key={x.id} className="flex flex-wrap items-baseline gap-2 border-b border-zinc-800 py-1">
                  <span className="text-zinc-200">{x.text}</span>
                  <Badge variant="outline" className="text-[10px] text-zinc-400">
                    {NEED_SOURCE_LABEL[x.source]}
                  </Badge>
                  <span className="text-xs text-zinc-400">
                    {x.company ?? ''}
                    {x.industry ? ` · ${x.industry}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
