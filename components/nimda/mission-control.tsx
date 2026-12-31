'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleHelp, EyeOff, Loader2, RefreshCw, Siren } from 'lucide-react'
import {
  MC_AREA_LABEL,
  MC_FRESHNESS_LABEL,
  MC_STATUS_LABEL,
  type McCard,
  type McStatus,
} from '@/lib/nimda/mission-control'

/**
 * Centrum dowodzenia: stan platformy na górze Panelu superadmina. Odczyt raz przy wejściu i po „Odśwież”
 * (bez odpytywania w pętli). Karty można ukryć na tym urządzeniu, ale karta krytyczna i każda karta
 * „Wymaga działania” jest zawsze widoczna.
 */

const HIDDEN_KEY = 'misk.nimda.centrum.hidden'

const TONE: Record<McStatus, { box: string; pill: string; Icon: typeof CheckCircle2 }> = {
  alert: { box: 'border-red-500/60 bg-red-500/5', pill: 'bg-red-500/15 text-red-700 dark:text-red-300', Icon: Siren },
  warn: {
    box: 'border-amber-500/50 bg-amber-500/5',
    pill: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    Icon: AlertTriangle,
  },
  unavailable: {
    box: 'border-dashed border-zinc-400 dark:border-zinc-700',
    pill: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300',
    Icon: CircleHelp,
  },
  ok: { box: '', pill: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', Icon: CheckCircle2 },
}

/** Ciemny panel superadmina albo jasny panel firmy MiSK (Administrator MiSK). */
const THEME = {
  dark: {
    h: 'text-white',
    sub: 'text-zinc-400',
    btn: 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white',
    card: 'bg-zinc-900 hover:border-zinc-500 hover:bg-zinc-800/60',
    okBorder: 'border-zinc-800',
    area: 'text-zinc-400',
    title: 'text-zinc-200',
    value: 'text-white',
    detail: 'text-zinc-400',
    foot: 'text-zinc-400',
    loading: 'border-zinc-800 bg-zinc-900 text-zinc-400',
    hide: 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
  },
  light: {
    h: 'text-foreground',
    sub: 'text-muted-foreground',
    btn: 'border-border bg-background text-foreground hover:bg-muted',
    card: 'bg-card hover:bg-muted/60',
    okBorder: 'border-border',
    area: 'text-muted-foreground',
    title: 'text-foreground',
    value: 'text-foreground',
    detail: 'text-muted-foreground',
    foot: 'text-muted-foreground',
    loading: 'border-border bg-card text-muted-foreground',
    hide: 'text-muted-foreground hover:bg-muted hover:text-foreground',
  },
} as const

const OVERALL_TEXT: Record<McStatus, string> = {
  alert: 'Coś wymaga działania',
  warn: 'Platforma działa – są sprawy do sprawdzenia',
  unavailable: 'Brak danych o stanie platformy',
  ok: 'Platforma działa bez zastrzeżeń',
}

function ago(iso: string | null, now: number): string {
  if (!iso) return 'czas nieznany'
  const min = Math.round((now - Date.parse(iso)) / 60_000)
  if (min < 1) return 'przed chwilą'
  if (min < 60) return `${min} min temu`
  const h = Math.round(min / 60)
  if (h < 48) return `${h} h temu`
  return `${Math.round(h / 24)} dni temu`
}

function canHide(c: McCard) {
  return !c.critical && c.status !== 'alert'
}

export function MissionControl({
  variant = 'dark',
  widok,
}: {
  variant?: 'dark' | 'light'
  /** 'misk' = karty Administratora MiSK (firma MiSK), bez narzędzi superadmina. */
  widok?: 'misk'
} = {}) {
  const th = THEME[variant]
  const hiddenKey = widok ? `${HIDDEN_KEY}.${widok}` : HIDDEN_KEY
  const [cards, setCards] = useState<McCard[] | null>(null)
  const [overall, setOverall] = useState<McStatus>('unavailable')
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [hidden, setHidden] = useState<string[]>([])
  const [showHidden, setShowHidden] = useState(false)

  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(hiddenKey) || '[]')
      if (Array.isArray(v)) setHidden(v.filter(x => typeof x === 'string'))
    } catch {
      /* brak zapisu – nic nie ukryte */
    }
  }, [hiddenKey])

  const saveHidden = (next: string[]) => {
    setHidden(next)
    try {
      localStorage.setItem(hiddenKey, JSON.stringify(next))
    } catch {
      /* tryb prywatny – ukrycie tylko do odświeżenia */
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/nimda/centrum${widok ? `?widok=${widok}` : ''}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) throw new Error(json?.error || `Błąd ${res.status}`)
      setCards(json.cards)
      setOverall(json.overall)
      setGeneratedAt(json.generatedAt)
    } catch (e) {
      setError((e as Error).message || 'Nie udało się wczytać stanu platformy')
    } finally {
      setLoading(false)
    }
  }, [widok])

  useEffect(() => {
    void load()
  }, [load])

  const now = generatedAt ? Date.parse(generatedAt) : Date.now()
  const visible = (cards ?? []).filter(c => showHidden || !canHide(c) || !hidden.includes(c.key))
  const hiddenCount = (cards ?? []).filter(c => canHide(c) && hidden.includes(c.key)).length
  const tone = TONE[overall]

  return (
    <section aria-labelledby="centrum-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="centrum-title" className={`text-lg font-semibold ${th.h}`}>
            Centrum dowodzenia
          </h2>
          <p className={`text-sm ${th.sub}`}>Stan platformy MiSK – bez wglądu w dokumenty i dane księgowe klientów.</p>
        </div>
        <div className="flex items-center gap-2">
          {cards && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${tone.pill}`}
              role="status"
            >
              <tone.Icon className="h-3.5 w-3.5" aria-hidden />
              {OVERALL_TEXT[overall]}
            </span>
          )}
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 disabled:opacity-60 ${th.btn}`}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            )}
            Odśwież stan
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-300">
          Nie udało się wczytać Centrum dowodzenia: {error}. Pozostałe sekcje panelu działają.
        </p>
      )}

      {!cards && !error && (
        <div className={`flex items-center gap-2 rounded-xl border p-4 text-sm ${th.loading}`}>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Sprawdzanie stanu platformy…
        </div>
      )}

      {cards && (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(c => {
            const t = TONE[c.status]
            const external = !!c.href && /^https?:\/\//.test(c.href)
            const body = (
              <>
                <span className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-semibold uppercase tracking-wide ${th.area}`}>
                    {MC_AREA_LABEL[c.area]}
                  </span>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${t.pill}`}>
                    <t.Icon className="h-3 w-3" aria-hidden />
                    {MC_STATUS_LABEL[c.status]}
                  </span>
                </span>
                <span className={`block text-sm font-medium ${th.title}`}>{c.title}</span>
                <span className={`block text-2xl font-bold leading-tight tabular-nums ${th.value}`}>
                  {c.value ?? '—'}
                </span>
                <span className={`block text-xs leading-snug ${th.detail}`}>{c.detail}</span>
                <span className={`mt-auto block pt-1 text-[11px] ${th.foot}`}>
                  Źródło: {c.source} · {MC_FRESHNESS_LABEL[c.freshness]}
                  {c.freshness !== 'unavailable' && <> · zmiana {ago(c.updatedAt, now)}</>}
                </span>
              </>
            )
            const cls = `flex h-full flex-col gap-1.5 rounded-xl border p-3 pr-9 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${th.card} ${t.box || th.okBorder}`
            return (
              <li key={c.key} className="relative">
                {!c.href ? (
                  <div className={cls}>{body}</div>
                ) : external ? (
                  <a href={c.href} target="_blank" rel="noopener noreferrer" className={cls}>
                    {body}
                  </a>
                ) : (
                  <Link href={c.href} className={cls}>
                    {body}
                  </Link>
                )}
                {canHide(c) && (
                  <button
                    type="button"
                    onClick={() =>
                      saveHidden(hidden.includes(c.key) ? hidden.filter(k => k !== c.key) : [...hidden, c.key])
                    }
                    title={hidden.includes(c.key) ? 'Pokaż na stałe' : 'Ukryj tę kartę na tym urządzeniu'}
                    aria-label={hidden.includes(c.key) ? `Pokaż kartę ${c.title}` : `Ukryj kartę ${c.title}`}
                    className={`absolute bottom-2 right-2 rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${th.hide}`}
                  >
                    <EyeOff className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {cards && hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowHidden(v => !v)}
          className={`text-xs underline-offset-2 hover:underline ${th.sub}`}
        >
          {showHidden ? 'Schowaj ukryte karty' : `Pokaż ukryte karty (${hiddenCount})`}
        </button>
      )}
    </section>
  )
}
