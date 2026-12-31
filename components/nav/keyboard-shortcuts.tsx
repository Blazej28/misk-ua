'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Keyboard } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/lib/context'
import { modalOpen } from '@/lib/keyboard-scroll'
import { isTypingTarget, neighbourCompany, shortcutAction, SHORTCUTS } from '@/lib/keyboard-shortcuts'

/**
 * Skróty klawiszowe (od 16.12.2026): „?” – okno ze ściągą, Alt+↓ / Alt+↑ – następny / poprzedni
 * klient w Trybie księgowej (bez wracania do listy firm).
 */
export function KeyboardShortcuts() {
  const { userCompanies, activeCompany, setActiveCompany, viewMode } = useApp()
  const [open, setOpen] = useState(false)
  const accountant = viewMode === 'accountant'

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const action = shortcutAction(e)
      if (!action) return
      const target = e.target instanceof Element ? e.target : null
      if (isTypingTarget(target)) return
      if (action === 'help') {
        if (modalOpen(document)) return
        e.preventDefault()
        setOpen(true)
        return
      }
      if (!accountant || modalOpen(document)) return
      const next = neighbourCompany(userCompanies, activeCompany?.id, action === 'next-company' ? 1 : -1)
      if (!next) return
      e.preventDefault()
      setActiveCompany(next)
      toast(`Pracujesz w firmie: ${next.name}`, { duration: 1800 })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [accountant, userCompanies, activeCompany?.id, setActiveCompany])

  const rows = SHORTCUTS.filter(s => accountant || !s.accountantOnly)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-5 w-5 text-primary" /> Skróty klawiszowe
          </DialogTitle>
          <DialogDescription>
            Działają, gdy kursor nie stoi w polu tekstowym. Na Macu zamiast Ctrl – Cmd.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y text-sm">
          {rows.map(s => (
            <li key={s.text} className="flex items-center justify-between gap-4 py-2">
              <span>{s.text}</span>
              <span className="flex shrink-0 gap-1">
                {s.keys.map(k => (
                  <kbd
                    key={k}
                    className="min-w-[1.75rem] rounded-md border border-b-2 bg-muted px-1.5 py-0.5 text-center font-mono text-xs"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
