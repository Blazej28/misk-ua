'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Mail, Phone, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DEMO_INFO, isDemoKind } from '@/lib/demo/kinds'
import { EXISTING_FEATURES, MISSING_FEATURES } from '@/lib/demo/personalize'

interface Lead {
  id: string
  name: string
  email: string
  phone: string | null
  company_name: string | null
  demo_kind: string
  status: 'new' | 'contacted' | 'converted' | 'closed'
  note: string | null
  personalization: Personalization[] | null
  consent_contact: boolean
  visits: number
  last_seen_at: string
  created_at: string
  active_demos: string[]
  account_removed: boolean
  /** Osoba weszła w demo z prawdziwego konta (bez formularza) */
  source_user_id?: string | null
  source_role?: string | null
  views?: { at: string; kind: string }[] | null
}

interface Personalization {
  at: string
  needs: string
  features: string[]
  missing: string[]
  color: string | null
  color_words: string | null
  /** Prośba o telefon z okienka w demo: kiedy dzwonić */
  call?: string
}

/** Kontakt zostawiony w demo ze zgodą (e-mail albo telefon) */
const hasContact = (l: Lead) => l.consent_contact && !!(l.email || l.phone)
const featLabel = (id: string) => EXISTING_FEATURES.find(f => f.id === id)?.label ?? id
const missLabel = (id: string) => MISSING_FEATURES.find(f => f.id === id)?.label ?? id

const STATUS: Record<Lead['status'], { label: string; cls: string }> = {
  new: { label: 'Nowy', cls: 'bg-rose-500/20 text-rose-300' },
  contacted: { label: 'Kontakt', cls: 'bg-amber-500/20 text-amber-300' },
  converted: { label: 'Klient', cls: 'bg-emerald-500/20 text-emerald-300' },
  closed: { label: 'Zamknięty', cls: 'bg-zinc-700 text-zinc-300' },
}

const kindLabel = (k: string) => (isDemoKind(k) ? DEMO_INFO[k].title : k)
const dt = (v: string) => new Date(v).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })

export default function DemoLeadsPage() {
  const [leads, setLeads] = useState<Lead[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'contact' | Lead['status']>('all')

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch('/api/nimda/demo-leads', { cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      setError(j.error ?? 'Błąd')
      setLeads([])
      return
    }
    setLeads(j.leads)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const patch = async (id: string, body: Record<string, unknown>) => {
    const r = await fetch('/api/nimda/demo-leads', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...body }),
    })
    if (!r.ok) return toast.error('Nie udało się zapisać')
    setLeads(prev => prev?.map(l => (l.id === id ? { ...l, ...body } : l)) ?? prev)
  }

  const shown = useMemo(
    () => (leads ?? []).filter(l => filter === 'all' || (filter === 'contact' ? hasContact(l) : l.status === filter)),
    [leads, filter],
  )
  const count = (s: Lead['status']) => (leads ?? []).filter(l => l.status === s).length

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link aria-label="Wstecz" href="/nimda" className="text-zinc-400 hover:text-white">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-white">Leady z demo</h1>
            <p className="text-sm text-zinc-400">
              Osoby, które zostawiły dane w „Wypróbuj demo” albo weszły w demo ze swojego konta (znaczek „Ma konto w
              programie”). Firmy demo kasują się po 7 dniach bez wejścia, dane zostają tutaj.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900 text-zinc-200">
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['all', 'contact', 'new', 'contacted', 'converted', 'closed'] as const).map(s => (
          <Button
            key={s}
            size="sm"
            variant={filter === s ? 'default' : 'outline'}
            className={filter === s ? '' : 'border-zinc-700 bg-zinc-900 text-zinc-300'}
            onClick={() => setFilter(s)}
          >
            {s === 'all'
              ? `Wszystkie (${leads?.length ?? 0})`
              : s === 'contact'
                ? `Zostawili kontakt (${(leads ?? []).filter(hasContact).length})`
                : `${STATUS[s].label} (${count(s)})`}
          </Button>
        ))}
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!leads ? (
        <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
      ) : shown.length === 0 ? (
        <p className="text-zinc-400">Brak leadów.</p>
      ) : (
        <div className="space-y-3">
          {shown.map(l => (
            <Card key={l.id} className="border-zinc-800 bg-zinc-900">
              <CardContent className="space-y-3 pt-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-white">
                      {l.name}
                      {l.company_name ? <span className="font-normal text-zinc-400"> · {l.company_name}</span> : null}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-300">
                      {l.email && (
                        <a href={`mailto:${l.email}`} className="inline-flex items-center gap-1 hover:text-white">
                          <Mail className="h-3.5 w-3.5" /> {l.email}
                        </a>
                      )}
                      {l.phone && (
                        <a href={`tel:${l.phone}`} className="inline-flex items-center gap-1 hover:text-white">
                          <Phone className="h-3.5 w-3.5" /> {l.phone}
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {l.source_user_id && (
                      <Badge className="bg-sky-500/20 text-sky-300">
                        Ma konto w programie{l.source_role ? `: ${l.source_role}` : ''}
                      </Badge>
                    )}
                    <Badge className={STATUS[l.status].cls}>{STATUS[l.status].label}</Badge>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-400">
                  <span>Wybrane demo: {kindLabel(l.demo_kind)}</span>
                  <span>Zapis: {dt(l.created_at)}</span>
                  <span>Ostatnio: {dt(l.last_seen_at)}</span>
                  <span>Wejścia: {l.visits}</span>
                  <span>
                    {l.account_removed
                      ? 'Konto demo usunięte (np. założył prawdziwe konto)'
                      : l.active_demos.length
                        ? `Aktywne dema: ${l.active_demos.map(kindLabel).join(', ')}`
                        : 'Firmy demo już skasowane'}
                  </span>
                </div>
                {(l.views ?? []).length > 0 && (
                  <div className="space-y-1 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs text-zinc-300">
                    <p className="font-semibold text-sky-300">Historia oglądania demo ({l.views!.length})</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {[...l.views!]
                        .reverse()
                        .slice(0, 30)
                        .map((v, i) => (
                          <span key={i}>
                            <span className="text-zinc-400">{dt(v.at)}</span> {kindLabel(v.kind)}
                          </span>
                        ))}
                    </div>
                  </div>
                )}
                {(l.personalization ?? []).length > 0 && (
                  <div className="space-y-2 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3 text-xs text-zinc-300">
                    <p className="font-semibold text-violet-300">Potrzeby i prośby ({l.personalization!.length})</p>
                    {[...l.personalization!].reverse().map((p, i) => (
                      <div key={i} className="space-y-1 border-t border-zinc-800 pt-2 first:border-0 first:pt-0">
                        <p className="text-zinc-400">{dt(p.at)}</p>
                        {p.call && <p className="font-semibold text-emerald-300">Prosi o telefon. Kiedy: {p.call}</p>}
                        {p.needs && <p className="whitespace-pre-wrap text-zinc-200">„{p.needs}”</p>}
                        {p.missing?.length > 0 && (
                          <p>
                            <span className="font-semibold text-amber-300">Do stworzenia: </span>
                            {p.missing.map(missLabel).join(', ')}
                          </p>
                        )}
                        {p.features?.length > 0 && (
                          <p>
                            <span className="text-zinc-400">Włączone w demo: </span>
                            {p.features.map(featLabel).join(', ')}
                          </p>
                        )}
                        {(p.color || p.color_words) && (
                          <p className="flex items-center gap-2">
                            <span className="text-zinc-400">Kolor:</span>
                            {p.color && (
                              <span
                                className="inline-block h-3 w-3 rounded-full border border-zinc-600"
                                style={{ background: p.color }}
                              />
                            )}
                            <span className="font-mono">{p.color}</span>
                            {p.color_words && <span>(„{p.color_words}”)</span>}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {(Object.keys(STATUS) as Lead['status'][]).map(s => (
                    <Button
                      key={s}
                      size="sm"
                      variant="outline"
                      disabled={l.status === s}
                      className="h-7 border-zinc-700 bg-zinc-950 text-xs text-zinc-300"
                      onClick={() => patch(l.id, { status: s })}
                    >
                      {STATUS[s].label}
                    </Button>
                  ))}
                  <input
                    defaultValue={l.note ?? ''}
                    placeholder="Notatka (zapis po wyjściu z pola)"
                    className="h-7 min-w-[220px] flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-200"
                    onBlur={e => e.target.value !== (l.note ?? '') && patch(l.id, { note: e.target.value })}
                  />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
