'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ListChecks, Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { MODULES, moduleLabel, type ModuleKey } from '@/lib/modules'
import { ADDON_PRICE, ADDON_TRIAL_MONTHS } from '@/lib/modules/addons'
import { flatText } from '@/lib/modules/catalog'
import {
  isFreeEverywhere,
  PACKAGE_ONLY,
  PLAN_CODES,
  PLAN_PACKAGES,
  samePlan,
  type ModulePlan,
  type ModulePlans,
} from '@/lib/modules/plans'

const API = '/api/nimda/moduly-w-pakietach'
const ROWS = MODULES.filter(m => !PACKAGE_ONLY.includes(m.key)).sort((a, b) => a.label.localeCompare(b.label, 'pl'))

async function call(init?: RequestInit): Promise<ModulePlans> {
  const r = await fetch(API, { cache: 'no-store', ...init })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'Nie udało się połączyć z serwerem')
  return d.plans
}

/** Superadmin: w których pakietach moduł jest w cenie, a w których płatny dodatkowo, i czy można kupić sam moduł. */
export default function ModulePlansPage() {
  const [saved, setSaved] = useState<ModulePlans | null>(null)
  const [plans, setPlans] = useState<ModulePlans>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    call()
      .then(p => {
        setSaved(p)
        setPlans(p)
      })
      .catch(e => setError((e as Error).message))
  }, [])

  const changed = useMemo(
    () => (saved ? ROWS.map(m => m.key).filter(k => !samePlan(plans[k]!, saved[k]!)) : []),
    [plans, saved],
  )
  const q = flatText(query).trim()
  const rows = q ? ROWS.filter(m => flatText(m.label).includes(q)) : ROWS
  const update = (key: ModuleKey, patch: Partial<ModulePlan>) =>
    setPlans(p => ({ ...p, [key]: { ...p[key]!, ...patch } }))

  const save = async () => {
    setSaving(true)
    try {
      const next = await call({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plans: Object.fromEntries(changed.map(k => [k, plans[k]])) }),
      })
      setSaved(next)
      setPlans(next)
      toast.success('Zapisano. Cennik na stronie pokaże zmianę w ciągu 2 minut.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const box = 'h-5 w-5 border-zinc-400'
  return (
    <div className="space-y-4 text-zinc-100">
      <div>
        <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-4 w-4" /> Panel
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <ListChecks className="h-6 w-6 text-amber-400" /> Moduły w pakietach
        </h1>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-400">
          <li>
            Zaznaczony pakiet: moduł jest w cenie. Niezaznaczony: płatny dodatkowo, {ADDON_TRIAL_MONTHS} miesiące za
            darmo, potem {ADDON_PRICE} zł netto miesięcznie.
          </li>
          <li>
            „Można kupić osobno”: firma w darmowym pakiecie Start może kupić sam ten moduł. Bez zaznaczenia musi wybrać
            wyższy pakiet.
          </li>
          <li>
            Zmiana działa od razu w cenniku, na liście modułów, w odpowiedziach MiSKi o cenach i w fakturach, których
            jeszcze nie przygotowano. Firmy, które mają już moduł bez dopłaty, dalej za niego nie płacą.
          </li>
        </ul>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!saved && !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />}
      {saved && (
        <>
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Szukaj modułu"
              aria-label="Szukaj modułu"
              className="pl-8"
            />
          </div>
          <div className="overflow-x-auto rounded-xl border border-zinc-800">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-zinc-900 text-zinc-300">
                <tr>
                  <th className="sticky left-0 z-10 bg-zinc-900 p-3 text-left font-semibold">Moduł</th>
                  <th className="p-3 font-semibold">Darmowy wszędzie</th>
                  {PLAN_PACKAGES.map(p => (
                    <th key={p.code} className="p-3 font-semibold">
                      {p.name}
                    </th>
                  ))}
                  <th className="p-3 font-semibold">Można kupić osobno</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(m => {
                  const plan = plans[m.key]!
                  const inStart = plan.included.includes('start')
                  const isChanged = changed.includes(m.key)
                  return (
                    <tr key={m.key} className="border-t border-zinc-800">
                      <th scope="row" className="sticky left-0 z-10 bg-zinc-950 p-3 text-left font-medium text-white">
                        {m.label}
                        {isChanged && <span className="ml-2 text-xs text-amber-400">zmienione</span>}
                      </th>
                      <td className="p-3 text-center">
                        <Checkbox
                          className={box}
                          checked={isFreeEverywhere(plan)}
                          onCheckedChange={v => update(m.key, { included: v ? [...PLAN_CODES] : ['firma_pro'] })}
                          aria-label={`${m.label}: darmowy wszędzie`}
                        />
                      </td>
                      {PLAN_PACKAGES.map(p => {
                        const on = plan.included.includes(p.code)
                        const blocked = p.code === 'start' && !on && !plan.solo
                        return (
                          <td key={p.code} className="p-3 text-center">
                            <Checkbox
                              className={box}
                              checked={on}
                              onCheckedChange={v =>
                                update(m.key, {
                                  included: PLAN_CODES.filter(c =>
                                    c === p.code ? v === true : plan.included.includes(c),
                                  ),
                                })
                              }
                              aria-label={`${m.label}: w cenie pakietu ${p.name}`}
                            />
                            <span className={`mt-1 block text-xs ${on ? 'text-emerald-400' : 'text-zinc-400'}`}>
                              {on ? 'w cenie' : blocked ? 'niedostępny' : `+${ADDON_PRICE} zł`}
                            </span>
                          </td>
                        )
                      })}
                      <td className="p-3 text-center">
                        <Checkbox
                          className={box}
                          checked={inStart || plan.solo}
                          disabled={inStart}
                          onCheckedChange={v => update(m.key, { solo: v === true })}
                          aria-label={`${m.label}: można kupić osobno`}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!rows.length && <p className="p-4 text-sm text-zinc-400">Nie ma takiego modułu.</p>}
          </div>
          <p className="text-sm text-zinc-400">
            Tylko jako część pakietu, z limitami w cenniku: {PACKAGE_ONLY.map(moduleLabel).join(', ')}. Krótkie opisy na
            kafelkach pakietów w cenniku są stałe i nie zmieniają się razem z tą listą.
          </p>
          <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t border-zinc-800 bg-zinc-950 py-3">
            <Button onClick={save} disabled={saving || !changed.length}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz
            </Button>
            <Button
              variant="outline"
              className="border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
              onClick={() => setPlans(saved)}
              disabled={saving || !changed.length}
            >
              Cofnij zmiany
            </Button>
            <span className="text-sm text-zinc-400" aria-live="polite">
              {changed.length ? `Niezapisane zmiany: ${changed.length}` : 'Wszystko zapisane'}
            </span>
          </div>
        </>
      )}
    </div>
  )
}
