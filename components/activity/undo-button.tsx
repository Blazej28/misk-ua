'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { History, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type React from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'
import { isTeamAdminRole } from '@/lib/team'
import { AL_T } from '@/lib/activity-log/texts'
import { setServerClock } from '@/lib/edit-conflict'
import { notifyListChanged, PURCHASES_CHANGED, SALES_CHANGED } from '@/lib/live-list'
import { cn } from '@/lib/utils'

interface Entry {
  ops: string[]
  at: string
  label: string
  undoable: boolean
  block: string | null
}

/** Pole tekstowe w fokusie: tam Ctrl+Z cofa wpisany tekst, nie zmiany w programie. */
const typing = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

/** Otwiera listę „Cofnij” (pozycja „Cofnij” w menu pod inicjałami). */
export const OPEN_UNDO_EVENT = 'misk:open-undo'

/** Otwiera listę. Z menu konta wołaj dopiero po jego zamknięciu (onCloseAutoFocus z preventDefault). */
export function openUndo() {
  window.dispatchEvent(new Event(OPEN_UNDO_EVENT))
}

/**
 * Lista „Cofnij” (od 14.12.2026 bez przycisku w górnym pasku – otwiera ją pozycja „Cofnij” w menu pod inicjałami): 10 ostatnich MOICH zmian w bieżącej firmie (nie innych osób).
 * „Cofnij” przy wpisie cofa ją razem z nowszymi (jak w edytorze tekstu). Ctrl+Z poza polem tekstowym otwiera listę.
 * Zapis zmian: historia działań (company_activity_log, migracja 289).
 */
export function UndoButton({ className, children }: { className?: string; children?: React.ReactNode }) {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const firstBtn = useRef<HTMLButtonElement>(null)
  const access = useCompanyAccess(companyId)
  const canHistory = !!access && (access.isSuperAdmin || isTeamAdminRole(access.role))

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await fetch(`/api/cofnij?company_id=${encodeURIComponent(companyId)}`)
      const j = (await r.json().catch(() => ({}))) as { entries?: Entry[]; now?: string; error?: string }
      if (j.now) setServerClock(j.now)
      setEntries(r.ok ? (j.entries ?? []) : [])
    } catch {
      setEntries([])
    }
  }, [companyId])

  // Zegar serwera dla ostrzeżenia „Ktoś zmienił to w międzyczasie” (raz na firmę)
  useEffect(() => {
    setEntries(null)
    void load()
  }, [load])

  useEffect(() => {
    if (open) void load().then(() => setTimeout(() => firstBtn.current?.focus(), 50))
  }, [open, load])

  // Ctrl+Z / Cmd+Z poza polem tekstowym: otwórz listę (cofnięcie potwierdza się Enterem albo kliknięciem)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'z' &&
        !typing() &&
        companyId
      ) {
        e.preventDefault()
        setOpen(true)
      }
    }
    const onOpen = () => companyId && setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_UNDO_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_UNDO_EVENT, onOpen)
    }
  }, [companyId])

  const undoUpTo = async (index: number) => {
    if (!companyId || !entries) return
    const list = entries.slice(0, index + 1)
    const blocked = list.find(e => !e.undoable)
    if (blocked) {
      toast.error(blocked.block ?? AL_T.notUndoable)
      return
    }
    setBusy(index)
    try {
      const r = await fetch('/api/cofnij', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ops: list.flatMap(e => e.ops) }),
      })
      const j = (await r.json().catch(() => ({}))) as { error?: string; count?: number }
      if (!r.ok) throw new Error(j.error || AL_T.undoFailed)
      if (!j.count) toast.info(AL_T.nothingToUndo)
      else
        toast.success(
          AL_T.undone(list.length === 1 ? list[0].label : `${list.length} × ${list[list.length - 1].label}`),
        )
      setOpen(false)
      notifyListChanged(PURCHASES_CHANGED)
      notifyListChanged(SALES_CHANGED)
      // Ekran pokazuje dane wczytane wcześniej: odświeżamy, żeby było widać przywrócony stan
      setTimeout(() => window.location.reload(), 900)
    } catch (e) {
      toast.error(`${AL_T.undoFailed}: ${(e as Error).message}`)
      void load()
    } finally {
      setBusy(null)
    }
  }

  if (!companyId) return <>{children}</>
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(AL_T.dateLocale, {
      timeZone: AL_T.timeZone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* Lista otwiera się pod elementem, przy którym stoi (menu pod inicjałami) */}
      <PopoverAnchor asChild>
        <div className={cn('inline-flex', className)}>{children}</div>
      </PopoverAnchor>
      <PopoverContent align="end" className="w-[min(26rem,calc(100vw-1rem))] p-0">
        <div className="border-b px-3 py-2">
          <div className="text-sm font-semibold">{AL_T.undoMenuTitle}</div>
          <div className="text-xs text-muted-foreground">{AL_T.undoMenuHint}</div>
        </div>
        <div className="max-h-[60vh] overflow-y-auto py-1">
          {entries === null ? (
            <div className="flex justify-center p-4">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : !entries.length ? (
            <div className="p-4 text-sm text-muted-foreground">{AL_T.undoEmpty}</div>
          ) : (
            entries.map((e, i) => (
              <div key={e.ops.join(',')} className="flex items-start gap-2 px-3 py-2 hover:bg-muted/60">
                <div className="min-w-0 flex-1">
                  <div className="text-sm leading-snug">{e.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {fmt(e.at)}
                    {!e.undoable && <span title={e.block ?? ''}> · {AL_T.notUndoable}</span>}
                  </div>
                </div>
                <Button
                  ref={i === 0 ? firstBtn : undefined}
                  size="sm"
                  variant={i === 0 ? 'default' : 'outline'}
                  disabled={busy !== null || !entries.slice(0, i + 1).every(x => x.undoable)}
                  title={e.block ?? (i > 0 ? AL_T.undoUpTo(i + 1) : AL_T.undoThis)}
                  onClick={() => void undoUpTo(i)}
                  className="shrink-0"
                >
                  {busy === i ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : i === 0 ? (
                    AL_T.undoThis
                  ) : (
                    AL_T.undoUpTo(i + 1)
                  )}
                </Button>
              </div>
            ))
          )}
        </div>
        {canHistory && (
          <Link
            href="/settings/historia"
            onClick={() => setOpen(false)}
            className="flex items-center gap-1.5 border-t px-3 py-2 text-xs text-primary hover:underline"
          >
            <History className="h-3.5 w-3.5" />
            {AL_T.historyLink}
          </Link>
        )}
      </PopoverContent>
    </Popover>
  )
}
