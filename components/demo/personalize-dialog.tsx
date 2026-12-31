'use client'

import { useMemo, useState } from 'react'
import { Check, Loader2, Palette, Plus, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EXISTING_FEATURES, analyzeNeeds } from '@/lib/demo/personalize'
import { BRAND_EVENT, BRAND_PRESETS, applyBrandColor, colorFromWords, normalizeHex } from '@/lib/brand-color'
import { writeActiveCompanyId } from '@/lib/active-company'
import { rememberPersonalized } from '@/lib/demo/personalized-note'

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  userId?: string
}

/**
 * „Spersonalizuj demo”: klient opisuje, czego potrzebuje. Funkcje, które program ma, włączamy w demo,
 * a tych, których nie ma, pokazujemy jako „stworzymy dla Ciebie”. Do tego wybór kolorystyki.
 */
export function PersonalizeDemoDialog({ open, onOpenChange, companyId, userId }: Props) {
  const [needs, setNeeds] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [unpicked, setUnpicked] = useState<Set<string>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const [color, setColor] = useState<string | null>(null)
  const [colorWords, setColorWords] = useState('')
  const [busy, setBusy] = useState(false)

  const analysis = useMemo(() => analyzeNeeds(needs), [needs])
  const matched = new Set(analysis.existing.map(f => f.id))
  const isOn = (id: string) => picked.has(id) || (matched.has(id) && !unpicked.has(id))
  const chosen = EXISTING_FEATURES.filter(f => isOn(f.id))
  const others = EXISTING_FEATURES.filter(f => !isOn(f.id))

  const toggle = (id: string) => {
    const on = isOn(id)
    setPicked(s => {
      const n = new Set(s)
      if (on) n.delete(id)
      else n.add(id)
      return n
    })
    setUnpicked(s => {
      const n = new Set(s)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })
  }

  const wordsColor = colorWords.trim() ? colorFromWords(colorWords) : null
  const picked_color = color

  const submit = async () => {
    // Opis koloru działa też bez klikania „Ustaw”; gdy nic nie wybrano, próbujemy odczytać kolor z opisu potrzeb
    const color = picked_color ?? wordsColor ?? (needs.trim() ? colorFromWords(needs) : null)
    setBusy(true)
    try {
      const r = await fetch('/api/demo/personalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          needs,
          features: chosen.map(f => f.id),
          missing: analysis.missing.map(f => f.id),
          color,
          colorWords,
        }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Nie udało się zapisać')
      if (color) {
        applyBrandColor(color)
        try {
          sessionStorage.setItem(`miska-brand:${companyId}`, color)
        } catch {
          /* nic */
        }
        window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: { companyId, color } }))
      }
      rememberPersonalized(companyId, {
        features: chosen.map(f => f.id),
        missing: j.wishlist ?? analysis.missing.map(f => f.id),
        color,
        needs,
      })
      toast.success('Demo dopasowane do Ciebie')
      if (userId) writeActiveCompanyId(userId, companyId)
      // Moduły wczytują się przy starcie, więc odświeżamy program
      window.location.href = '/client'
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  const canSave = !!needs.trim() || chosen.length > 0 || !!color || !!wordsColor

  return (
    <Dialog open={open} onOpenChange={o => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-primary" /> Spersonalizuj demo
          </DialogTitle>
          <DialogDescription>
            Napisz, czego potrzebujesz w swoim programie. To, co MiSKa już potrafi, włączymy od razu w tym demo. Resztę
            przygotujemy dla Ciebie.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-2">
            <label htmlFor="pd-needs" className="text-sm font-medium">
              1. Czego potrzebujesz?
            </label>
            <Textarea
              id="pd-needs"
              rows={4}
              value={needs}
              onChange={e => setNeeds(e.target.value)}
              placeholder="Np. mam salon i 4 pracowników. Chcę grafik pracy, rozliczać prowizje, wystawiać faktury do KSeF i pilnować ZUS. Przydałyby się SMS-y z przypomnieniem o wizycie."
            />
          </section>

          <section className="space-y-2">
            <p className="text-sm font-medium">2. Włączymy w Twoim demo</p>
            {chosen.length === 0 ? (
              <p className="text-sm text-muted-foreground">Opisz swoje potrzeby albo wybierz funkcje poniżej.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {chosen.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => toggle(f.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-primary/10 px-3 py-1 text-xs font-medium text-primary transition hover:bg-primary/15"
                    title="Kliknij, żeby odznaczyć"
                  >
                    <Check className="h-3.5 w-3.5" /> {f.label}
                  </button>
                ))}
              </div>
            )}
            {others.length > 0 && (
              <div>
                <button
                  type="button"
                  className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                  onClick={() => setShowAll(v => !v)}
                >
                  {showAll ? 'Ukryj pozostałe funkcje' : `Dodaj inne funkcje programu (${others.length})`}
                </button>
                {showAll && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {others.map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => toggle(f.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground"
                      >
                        <Plus className="h-3.5 w-3.5" /> {f.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {analysis.missing.length > 0 && (
            <section className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-3">
              <p className="text-sm font-medium">Tego jeszcze nie ma. Stworzymy to dla Ciebie</p>
              <ul className="space-y-1 text-sm">
                {analysis.missing.map(f => (
                  <li key={f.id} className="flex items-start gap-2">
                    <Wand2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>
                      {f.label} <span className="text-muted-foreground">· napiszemy to dla Ciebie</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Pojawią się w menu po lewej jako „Napiszemy dla Ciebie”. Cały Twój opis trafi do naszego zespołu, więc
                nic nie zginie.
              </p>
            </section>
          )}

          <section className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Palette className="h-4 w-4 text-primary" /> 3. Jaka kolorystyka Ci się podoba?
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {BRAND_PRESETS.map(p => (
                <button
                  key={p.hex}
                  type="button"
                  title={p.name}
                  aria-label={p.name}
                  onClick={() => setColor(color === p.hex ? null : p.hex)}
                  className="grid h-8 w-8 place-items-center rounded-full ring-offset-2 ring-offset-background transition hover:scale-110"
                  style={{
                    background: p.hex,
                    boxShadow: color === p.hex ? `0 0 0 2px var(--background), 0 0 0 4px ${p.hex}` : undefined,
                  }}
                >
                  {color === p.hex && <Check className="h-4 w-4 text-white" />}
                </button>
              ))}
              <label
                className="relative grid h-8 w-8 cursor-pointer place-items-center overflow-hidden rounded-full border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
                title="Dowolny kolor"
              >
                <input
                  type="color"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  value={color ?? '#1f2f6b'}
                  onChange={e => setColor(normalizeHex(e.target.value))}
                />
              </label>
              {color && (
                <span className="ml-1 inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="h-4 w-4 rounded-full border" style={{ background: color }} />
                  <span className="font-mono">{color}</span>
                  <button type="button" className="underline-offset-2 hover:underline" onClick={() => setColor(null)}>
                    standardowe kolory
                  </button>
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <Input
                value={colorWords}
                onChange={e => setColorWords(e.target.value)}
                placeholder="Albo opisz kolor słowami, np. butelkowa zieleń, pudrowy róż"
              />
              <Button
                type="button"
                variant="outline"
                disabled={!wordsColor}
                onClick={() => wordsColor && setColor(wordsColor)}
              >
                {wordsColor && (
                  <span className="mr-1.5 h-3.5 w-3.5 rounded-full border" style={{ background: wordsColor }} />
                )}
                Ustaw
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Kolor zmienisz albo przywrócisz standardowy w Ustawieniach programu, w sekcji Kolor firmy.
            </p>
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Anuluj
          </Button>
          <Button onClick={submit} disabled={busy || !canSave}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />}
            Dopasuj demo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
