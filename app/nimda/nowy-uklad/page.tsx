'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, ToggleRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import {
  FEATURE_FLAGS,
  FEATURE_FLAGS_KEY,
  FEATURE_MODES,
  FLAG_INFO,
  parseFlagSettings,
  parsePilots,
  type FeatureFlag,
  type FeatureMode,
  type FlagSetting,
  type FlagSettings,
} from '@/lib/feature-flags/core'

const MODE: Record<FeatureMode, { label: string; desc: string }> = {
  off: {
    label: 'Wyłączone u wszystkich',
    desc: 'Awaryjny wyłącznik: ma pierwszeństwo przed wyborem osoby. Wszyscy widzą dotychczasowy widok, dane zostają.',
  },
  pilot: {
    label: 'Pilotaż',
    desc: 'Przełącznik widzi superadmin, konta demo i osoby z listy poniżej. U pozostałych nic się nie zmienia.',
  },
  optin: { label: 'Dla chętnych', desc: 'Przełącznik widzi każdy, na początku jest wyłączony.' },
  on: { label: 'Włączone u wszystkich', desc: 'Nowy widok od razu, każdy może wrócić do poprzedniego.' },
}

/** Superadmin: tryb nowych widoków (w tym awaryjne wyłączenie) i lista osób z pilotażu. */
export default function FeatureFlagsPage() {
  const [settings, setSettings] = useState<FlagSettings | null>(null)
  const [failed, setFailed] = useState(false)
  const [pilots, setPilots] = useState<Partial<Record<FeatureFlag, string>>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const read = async () => {
    const r = await fetch('/api/nimda?type=settings', { cache: 'no-store' })
    const d = await r.json()
    if (!r.ok || !d?.settings) throw new Error('Nie udało się wczytać ustawień')
    return parseFlagSettings(d.settings[FEATURE_FLAGS_KEY] ?? null)
  }
  useEffect(() => {
    read()
      .then(setSettings)
      .catch(() => setFailed(true))
  }, [])

  const save = async (flag: FeatureFlag, change: Partial<FlagSetting>, what: string) => {
    setSaving(`${flag}|${what}`)
    try {
      // Zapis na świeżo odczytanych ustawieniach: druga otwarta karta nie cofa cudzej zmiany innej flagi
      const current = await read()
      const next = { ...current, [flag]: { ...current[flag], ...change } }
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update-setting', key: FEATURE_FLAGS_KEY, value: JSON.stringify(next) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!data.success) throw new Error(data.error || 'Nie udało się zapisać')
      setSettings(next)
      setPilots(p => ({ ...p, [flag]: undefined }))
      toast.success('Zapisano. Otwarte karty zmienią się po powrocie do nich albo po odświeżeniu strony.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div>
        <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-4 w-4" /> Panel
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <ToggleRight className="h-6 w-6 text-emerald-400" /> Nowy układ i przełączniki
        </h1>
        <p className="text-sm text-zinc-400">
          Kto widzi nowe widoki programu. Zmiana dotyczy tylko wyglądu: dane, adresy i uprawnienia są te same w obu
          widokach.
        </p>
      </div>

      {failed ? (
        <p className="text-sm text-amber-300">Nie udało się wczytać ustawień. Odśwież stronę.</p>
      ) : !settings ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      ) : (
        FEATURE_FLAGS.map(flag => {
          const s = settings[flag]
          const text = pilots[flag] ?? s.pilots.join('\n')
          return (
            <Card key={flag} className="border-zinc-800 bg-zinc-900">
              <CardContent className="space-y-4 p-4">
                <div>
                  <h2 className="font-medium text-white">{FLAG_INFO[flag].label}</h2>
                  <p className="text-sm text-zinc-400">{FLAG_INFO[flag].desc}</p>
                </div>
                <div className="space-y-2" role="radiogroup" aria-label={FLAG_INFO[flag].label}>
                  {FEATURE_MODES.map(m => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={s.mode === m}
                      disabled={saving !== null}
                      onClick={() => s.mode !== m && save(flag, { mode: m }, 'mode')}
                      className={`block w-full rounded-xl border p-3 text-left transition-colors ${
                        s.mode === m
                          ? 'border-emerald-500 bg-emerald-500/10'
                          : 'border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/60'
                      }`}
                    >
                      <span className="block font-medium text-white">{MODE[m].label}</span>
                      <span className="block text-sm text-zinc-400">{MODE[m].desc}</span>
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  <label htmlFor={`pilots-${flag}`} className="text-sm font-medium text-zinc-200">
                    Osoby z pilotażu (e-maile kont, każdy w nowej linii)
                  </label>
                  <Textarea
                    id={`pilots-${flag}`}
                    rows={4}
                    value={text}
                    onChange={e => setPilots(p => ({ ...p, [flag]: e.target.value }))}
                    className="border-zinc-700 bg-zinc-950 text-zinc-100"
                  />
                  <Button
                    size="sm"
                    disabled={saving !== null || pilots[flag] === undefined}
                    onClick={() => save(flag, { pilots: parsePilots(text) }, 'pilots')}
                  >
                    {saving === `${flag}|pilots` && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Zapisz listę
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })
      )}
    </div>
  )
}
