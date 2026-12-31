'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Bomb, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

const KEY = 'misk:panel-bomba-card-hidden'

/**
 * Zachęta na Panelu księgowej: nowe biuro przejmuje klientów od poprzedniego biura → Panel Bomba.
 * „Nie teraz” chowa kartę na tym urządzeniu (panel dalej jest w menu i w Ustawieniach).
 */
export function PanelBombaCard() {
  const [hidden, setHidden] = useState(true)
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(KEY) === '1')
    } catch {
      setHidden(false)
    }
  }, [])
  if (hidden) return null
  const hide = () => {
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      /* prywatny tryb przeglądarki */
    }
    setHidden(true)
  }
  return (
    <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-orange-500/15 via-rose-500/10 to-violet-500/15 p-5">
      <button
        type="button"
        onClick={hide}
        className="absolute right-3 top-3 rounded p-1 text-muted-foreground hover:bg-background/60"
        aria-label="Nie teraz"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="w-fit rounded-2xl bg-orange-700 p-3 text-white shadow-lg">
          <Bomb className="h-6 w-6" />
        </div>
        <div className="flex-1">
          <div className="text-lg font-semibold">Przejmujesz klientów od innego biura?</div>
          <p className="text-sm text-muted-foreground">
            Panel Bomba – przenoszenie danych ze starego biura: wrzuć wszystkie pliki do jednej skrytki, a MiSKa
            rozpozna każdy z nich, powie, co z nim zrobić, i poprowadzi Cię checklistą, żeby niczego nie zabrakło.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild className="bg-orange-700 hover:bg-orange-800">
            <Link href="/przeniesienie">Otwórz Panel Bomba</Link>
          </Button>
          <Button variant="ghost" onClick={hide}>
            Nie teraz
          </Button>
        </div>
      </div>
    </div>
  )
}
