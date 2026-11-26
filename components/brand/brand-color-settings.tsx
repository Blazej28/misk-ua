'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Palette, RotateCcw } from 'lucide-react'
import { BRAND_EVENT, BRAND_PRESETS, applyBrandColor, colorFromWords, normalizeHex } from '@/lib/brand-color'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'

/** Ustawienia programu → Kolorystyka: gotowe kolory, dowolny kolor, opis słowami, powrót do standardu. */
export function BrandColorSettings({ companyId }: { companyId: string }) {
  const { toast } = useToast()
  const [color, setColor] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [words, setWords] = useState('')
  const pickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Natywny wybór koloru zgłasza zmianę przy każdym ruchu myszy: pokazujemy podgląd i zapisujemy po chwili spokoju
  const pick = (hex: string) => {
    applyBrandColor(hex)
    if (pickTimer.current) clearTimeout(pickTimer.current)
    pickTimer.current = setTimeout(() => save(hex), 700)
  }
  useEffect(() => () => {
    if (pickTimer.current) clearTimeout(pickTimer.current)
  }, [])

  useEffect(() => {
    setLoaded(false)
    fetch(`/api/company-brand?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setColor(normalizeHex(d?.color)))
      .finally(() => setLoaded(true))
  }, [companyId])

  const save = async (next: string | null) => {
    setSaving(true)
    try {
      const r = await fetch('/api/company-brand', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, color: next }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
      setColor(next)
      window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: { companyId, color: next } }))
      toast({ title: next ? 'Zapisano kolorystykę' : 'Przywrócono standardowe kolory' })
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const fromWords = words.trim() ? colorFromWords(words) : null

  return (
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-2 text-sm">
          <Palette className="h-4 w-4 text-primary" />
          {!loaded ? (
            <span className="text-muted-foreground">Wczytywanie…</span>
          ) : color ? (
            <span>
              Własny kolor firmy: <b className="font-mono">{color}</b>
            </span>
          ) : (
            <span className="text-muted-foreground">Standardowa kolorystyka MiSKA</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {BRAND_PRESETS.map(p => (
            <button
              key={p.hex}
              type="button"
              title={p.name}
              aria-label={p.name}
              disabled={saving}
              onClick={() => save(p.hex)}
              className="grid h-9 w-9 place-items-center rounded-full ring-offset-2 ring-offset-background transition hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ background: p.hex }}
            >
              {color === p.hex && <Check className="h-4 w-4 text-white" />}
            </button>
          ))}
          <label className="relative grid h-9 w-9 cursor-pointer place-items-center overflow-hidden rounded-full border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" title="Dowolny kolor">
            <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={color ?? '#1f2f6b'} onChange={e => pick(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="max-w-xs" placeholder="albo opisz kolor, np. butelkowa zieleń" value={words} onChange={e => setWords(e.target.value)} />
          <Button type="button" variant="outline" size="sm" disabled={!fromWords || saving} onClick={() => fromWords && save(fromWords)}>
            {fromWords && <span className="mr-1.5 inline-block h-3.5 w-3.5 rounded-full" style={{ background: fromWords }} />}
            Ustaw
          </Button>
          {words.trim() && !fromWords && <span className="text-xs text-muted-foreground">Nie rozpoznaliśmy koloru, wybierz go z palety.</span>}
        </div>
        <Button type="button" variant="ghost" size="sm" disabled={!color || saving} onClick={() => save(null)}>
          {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
          Przywróć standardowy kolor
        </Button>
      </CardContent>
    </Card>
  )
}
