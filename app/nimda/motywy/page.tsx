'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Check, Loader2, Snowflake } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { MiskLogo } from '@/components/brand/misk-logo'
import {
  autoSeason,
  easterSunday,
  parseSeasonMode,
  resolveSeason,
  SEASON_LABEL,
  SEASON_SETTING_KEY,
  SEASON_THEMES,
  type SeasonMode,
} from '@/lib/season-theme'
import { setSeasonModeLocal } from '@/lib/season-theme-client'

const fmtDay = (d: Date) => d.toLocaleDateString(APP_LOCALE, { day: 'numeric', month: 'long' })

/** Superadmin: motyw sezonowy dla wszystkich (automatycznie z kalendarza, wybrany na stałe albo wyłączony). */
export default function SeasonThemesPage() {
  const [mode, setMode] = useState<SeasonMode | null>(null)
  const [saving, setSaving] = useState<SeasonMode | null>(null)

  useEffect(() => {
    fetch('/api/public/season-theme', { cache: 'no-store' })
      .then(r => r.json())
      .then(d => setMode(parseSeasonMode(d?.mode)))
      .catch(() => setMode('auto'))
  }, [])

  const save = async (next: SeasonMode) => {
    setSaving(next)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update-setting', key: SEASON_SETTING_KEY, value: next }),
      })
      const data = await res.json()
      if (!data.success) throw new Error(data.error || 'Nie udało się zapisać')
      setMode(next)
      setSeasonModeLocal(next)
      toast.success('Zapisano. Użytkownicy zobaczą zmianę w ciągu ok. minuty (po odświeżeniu strony).')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setSaving(null)
    }
  }

  const now = new Date()
  const year = now.getMonth() >= 4 ? now.getFullYear() + 1 : now.getFullYear()
  const easter = easterSunday(year)
  const palm = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 7)
  const easterMon = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() + 1)
  const active = mode ? resolveSeason(mode, now) : null
  const autoNow = autoSeason(now)

  const options: { key: SeasonMode; label: string; desc: string }[] = [
    {
      key: 'auto',
      label: 'Automatycznie (z kalendarza)',
      desc: `Święta: 11–31 grudnia. Wielkanoc ${year}: ${fmtDay(palm)} – ${fmtDay(easterMon)}. Poza tym bez dekoracji.${
        autoNow ? ` Teraz: ${SEASON_LABEL[autoNow]}.` : ''
      }`,
    },
    ...SEASON_THEMES.map(t => ({ key: t.key as SeasonMode, label: `${t.label} – włączone na stałe`, desc: t.desc })),
    { key: 'off', label: 'Wyłączone', desc: 'Żadnych dekoracji, także w Święta i na Wielkanoc' },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div>
        <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-4 w-4" /> Panel
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <Snowflake className="h-6 w-6 text-sky-400" /> Motywy sezonowe
        </h1>
        <p className="text-sm text-zinc-400">
          Dekoracje przy logo MiSK (lampki, pisanki, kwiatki, słoneczko) i padający śnieg lub płatki. Działa we
          wszystkich firmach i na stronie logowania. Teraz aktywny:{' '}
          <span className="font-medium text-zinc-200">{active ? SEASON_LABEL[active] : 'brak'}</span>.
        </p>
      </div>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardContent className="flex justify-center p-8 pt-12">
          <MiskLogo tone="dark" className="w-64" />
        </CardContent>
      </Card>

      {mode === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      ) : (
        <div className="space-y-2" role="radiogroup" aria-label="Motyw sezonowy">
          {options.map(o => {
            const selected = mode === o.key
            return (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={saving !== null}
                onClick={() => !selected && save(o.key)}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                  selected
                    ? 'border-sky-500 bg-sky-500/10'
                    : 'border-zinc-800 bg-zinc-900 hover:border-zinc-600 hover:bg-zinc-800/60'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    selected ? 'border-sky-400 bg-sky-500 text-white' : 'border-zinc-600'
                  }`}
                >
                  {saving === o.key ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    selected && <Check className="h-3 w-3" />
                  )}
                </span>
                <span>
                  <span className="block font-medium text-white">{o.label}</span>
                  <span className="block text-sm text-zinc-400">{o.desc}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
