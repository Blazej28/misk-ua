'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

/** Mały przycisk „Kopiuj” (kwota, numer rachunku) – do wklejenia w bankowości. */
export function CopyButton({ value, label, className }: { value: string; label: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      title={`Kopiuj: ${label}`}
      aria-label={`Kopiuj: ${label}`}
      onClick={async e => {
        e.stopPropagation()
        try {
          await navigator.clipboard.writeText(value)
          setDone(true)
          toast.success(`Skopiowano: ${label}`, { duration: 1500 })
          window.setTimeout(() => setDone(false), 1500)
        } catch {
          toast.error('Nie udało się skopiować – zaznacz tekst i użyj Ctrl+C')
        }
      }}
      className={cn(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
        className,
      )}
    >
      {done ? (
        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
    </button>
  )
}
