'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { BusinessProfileCard, type ProfileRow } from '@/components/onboarding/business-profile'
import { NeedsReport } from '@/components/onboarding/needs-report'
import { ModulesSettings } from '@/components/modules/modules-settings'
import type { ModuleFlags } from '@/lib/modules'
import type { MyCompanyAccess } from '@/lib/use-company-access'

interface Item extends ProfileRow {
  company_id: string
  company: { id: string; name: string; nip: string | null; pkd_main: string | null; created_at: string }
  modules: ModuleFlags
}

const STATUS: Record<string, string> = { pending: 'Nie zaczęty', in_progress: 'W trakcie', completed: 'Zakończony' }

/** Panel superadmina → „Onboarding firm”: profile działalności, moduły, zwolnienie z obowiązku; zakładka „Potrzeby klientów”. */
export default function NimdaOnboardingPage() {
  const [tab, setTab] = useState<'firms' | 'needs'>('firms')
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/nimda/onboarding', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setItems(d.items)
    } catch (e) {
      setError((e as Error).message)
      setItems([])
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (items ?? []).filter(
      i =>
        !s ||
        i.company.name.toLowerCase().includes(s) ||
        (i.company.nip ?? '').includes(s) ||
        (i.analysis?.industryLabel ?? '').toLowerCase().includes(s),
    )
  }, [items, q])

  const setRequired = async (companyId: string, required: boolean) => {
    const r = await fetch('/api/nimda/onboarding', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, required }),
    })
    if (!r.ok) return toast.error('Nie udało się zapisać')
    toast.success(required ? 'Onboarding znowu obowiązkowy' : 'Firma zwolniona z obowiązkowego onboardingu')
    void load()
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link aria-label="Wstecz" href="/nimda">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-white">Onboarding firm</h1>
            <p className="text-sm text-zinc-400">
              Opis działalności, analiza MiSKi, moduły każdej firmy i zbiorczy raport potrzeb
            </p>
          </div>
        </div>
        <div className="flex gap-1 rounded-lg border border-zinc-800 p-1" role="tablist">
          {(
            [
              ['firms', 'Firmy'],
              ['needs', 'Potrzeby klientów'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`rounded-md px-3 py-1 text-sm ${tab === k ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}
            >
              {l}
            </button>
          ))}
        </div>
        {tab === 'firms' && (
          <div className="flex gap-2">
            <Input
              placeholder="Szukaj: firma, NIP, branża"
              value={q}
              onChange={e => setQ(e.target.value)}
              className="w-56"
            />
            <Button variant="outline" size="icon" onClick={load} aria-label="Odśwież">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>

      {tab === 'needs' && <NeedsReport />}
      {tab === 'firms' && (
        <>
          {items === null && <Loader2 className="mx-auto h-6 w-6 animate-spin text-zinc-400" />}
          {error && <p className="text-sm text-red-400">{error}</p>}
          {items && !list.length && !error && <p className="text-sm text-zinc-400">Brak firm z onboardingiem.</p>}

          <ul className="space-y-2">
            {list.map(i => (
              <li key={i.company_id} className="rounded-lg border border-zinc-800 bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setOpen(open === i.company_id ? null : i.company_id)}
                  className="flex w-full flex-wrap items-center gap-2 p-3 text-left"
                >
                  <span className="font-medium text-white">{i.company.name}</span>
                  {i.company.nip && <span className="text-xs text-zinc-400">NIP {i.company.nip}</span>}
                  {i.analysis && <Badge variant="secondary">{i.analysis.industryLabel}</Badge>}
                  <Badge variant="outline">{STATUS[i.status] ?? i.status}</Badge>
                  {i.required && i.status !== 'completed' && (
                    <Badge className="bg-amber-500/20 text-amber-300">panel zablokowany</Badge>
                  )}
                  {!i.required && <span className="text-xs text-zinc-400">dobrowolny</span>}
                </button>
                {open === i.company_id && (
                  <div className="space-y-4 border-t border-zinc-800 p-3">
                    <BusinessProfileCard row={i} />
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-white">Moduły firmy (zmiana działa od razu)</p>
                      <ModulesSettings
                        companyId={i.company_id}
                        access={{
                          isSuperAdmin: true,
                          role: null,
                          permissions: [],
                          view: {} as MyCompanyAccess['view'],
                          modules: i.modules,
                        }}
                      />
                    </div>
                    {i.status !== 'completed' && (
                      <Button variant="outline" size="sm" onClick={() => setRequired(i.company_id, !i.required)}>
                        {i.required ? 'Zwolnij z obowiązkowego onboardingu' : 'Przywróć obowiązkowy onboarding'}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
