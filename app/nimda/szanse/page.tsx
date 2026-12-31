'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { APP_LOCALE } from '@/lib/country'
import type { BusinessTip, TipStatus } from '@/lib/nightshift/tips'

const STATUS: Record<TipStatus, string> = {
  nowe: 'Do decyzji',
  pilotaz: 'Do sprawdzenia',
  w_toku: 'W trakcie',
  wdrozone: 'Wdrożone',
  odrzucone: 'Odrzucone',
}
const FOR: Record<BusinessTip['for'], string> = { biura: 'dla biur', firmy: 'dla firm', oba: 'dla biur i firm' }
const FILTERS = [
  { key: 'all', label: 'Wszystkie' },
  { key: 'top', label: 'Największe szanse' },
  { key: 'post', label: 'Pomysły na posty' },
] as const

const day = (s: string) =>
  new Date(`${s}T12:00:00`).toLocaleDateString(APP_LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })

/** Panel superadmina → „Szanse i pomysły na posty”: podpowiedzi z nocnego przeglądu MiSK, najnowsze na górze. */
export default function BusinessTipsPage() {
  const [tips, setTips] = useState<BusinessTip[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all')

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/nimda/szanse', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Nie udało się wczytać podpowiedzi')
      setTips(d.tips)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const copy = async (t: BusinessTip) => {
    try {
      await navigator.clipboard.writeText(t.post ?? `${t.postIdea}\n\n${t.why}`)
      toast.success('Skopiowano')
    } catch {
      toast.error('Nie udało się skopiować. Zaznacz tekst ręcznie.')
    }
  }

  const shown = (tips ?? []).filter(t => (filter === 'top' ? t.top : filter === 'post' ? t.post || t.postIdea : true))

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link aria-label="Wstecz" href="/nimda">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-xl font-semibold text-white">Szanse i pomysły na posty</h1>
          <p className="text-sm text-zinc-400">Podpowiedzi z nocnego przeglądu MiSK. Najnowsze są na górze.</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(f => (
          <Button
            key={f.key}
            size="sm"
            variant={filter === f.key ? 'default' : 'outline'}
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!tips && !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />}
      {tips && !shown.length && <p className="text-sm text-zinc-400">Brak wpisów w tym widoku.</p>}

      {shown.map(t => (
        <Card key={t.id}>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span>{day(t.date)}</span>
              <span>{FOR[t.for]}</span>
              <Badge variant="secondary">{STATUS[t.status]}</Badge>
              {t.top && <Badge>Największa szansa</Badge>}
            </div>
            <h2 className="text-base font-semibold text-white">{t.title}</h2>
            <p className="text-sm text-zinc-300">{t.why}</p>
            <p className="text-sm text-zinc-300">
              <span className="font-medium text-white">Co dalej: </span>
              {t.next}
            </p>
            {(t.post || t.postIdea) && (
              <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
                <p className="text-xs text-zinc-400">
                  {t.postedAt ? `Post opublikowany: ${day(t.postedAt)}` : t.post ? 'Gotowy post' : 'Pomysł na post'}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm text-zinc-200">{t.post ?? t.postIdea}</p>
                <Button size="sm" variant="outline" onClick={() => void copy(t)}>
                  <Copy className="mr-1 h-4 w-4" /> Kopiuj
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
