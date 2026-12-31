'use client'

import { useState } from 'react'
import { AlertTriangle, ChevronDown, ExternalLink, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CC_T } from '@/lib/client-comm/texts'

const G = CC_T.waGuide

/** Podpowiedź prostszej opcji dla firm, które mają WhatsApp Business tylko na telefonie. */
export function WaSimpleHint({ onChooseManual, disabled }: { onChooseManual: () => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-sky-200 bg-sky-50 p-3 text-sm dark:border-sky-900 dark:bg-sky-950/40 sm:flex-row sm:items-start">
      <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" />
      <div className="flex-1 space-y-2">
        <div className="font-medium">{G.simpleTitle}</div>
        <p className="text-xs text-muted-foreground">{G.simpleText}</p>
        <Button size="sm" variant="outline" disabled={disabled} onClick={onChooseManual}>
          {G.simpleButton}
        </Button>
      </div>
    </div>
  )
}

/** Rozwijany przewodnik: skąd wziąć Phone Number ID, WABA ID, stały token i PIN do ręcznego podłączenia numeru. */
export function WaOwnGuide() {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-md border">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 p-3 text-left text-sm font-medium hover:bg-muted/50"
      >
        {G.open}
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t p-3 text-sm">
          <p className="text-muted-foreground">{G.intro}</p>
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
            <div className="mb-1 flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" /> {G.warnTitle}
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs text-amber-900 dark:text-amber-200">
              {G.warn.map(w => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
          <ol className="space-y-3">
            {G.steps.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {i + 1}
                </span>
                <div className="space-y-1">
                  <div className="font-medium">{s.title}</div>
                  <p className="text-xs text-muted-foreground">{s.text}</p>
                  {s.link && (
                    <a
                      href={s.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                    >
                      {G.openLink} {s.link.replace(/^https:\/\//, '').replace(/\/$/, '')}{' '}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">{G.help}</p>
        </div>
      )}
    </div>
  )
}
