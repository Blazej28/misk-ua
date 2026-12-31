'use client'

import { useEffect, useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface Summary {
  file_name: string | null
  count: number
  linked: number
}

/**
 * „Usuń wyciąg” (Moje dokumenty → wyciąg → „⋯”, Wyciągi bankowe → operacje z jednego wyciągu):
 * pokazuje, ile operacji zniknie i ile rozliczeń zostanie cofniętych, i dopiero po potwierdzeniu usuwa cały wyciąg.
 */
export function DeleteImportDialog({
  importId,
  onClose,
  onDeleted,
}: {
  importId: string | null
  onClose: () => void
  onDeleted?: () => void
}) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setSummary(null)
    setError(null)
    if (!importId) return
    let live = true
    fetch(`/api/invoicing/bank/imports/${importId}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!live) return
        if (!r.ok) setError(j.error ?? 'Nie udało się wczytać wyciągu')
        else setSummary(j as Summary)
      })
      .catch(() => live && setError('Nie udało się wczytać wyciągu'))
    return () => {
      live = false
    }
  }, [importId])

  const remove = async () => {
    if (!importId) return
    setBusy(true)
    try {
      const r = await fetch(`/api/invoicing/bank/imports/${importId}`, { method: 'DELETE' })
      const j = (await r.json().catch(() => ({}))) as { error?: string; removed?: number; unlinked?: number }
      if (!r.ok) throw new Error(j.error ?? 'Nie udało się usunąć wyciągu')
      toast.success(
        `Usunięto wyciąg: ${j.removed ?? 0} operacji${j.unlinked ? `, cofnięto ${j.unlinked} rozliczeń` : ''}`,
      )
      onDeleted?.()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!importId} onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Usunąć cały wyciąg?</DialogTitle>
          <DialogDescription className="break-words">{summary?.file_name ?? 'Wgrany wyciąg bankowy'}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !summary ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <p>
              Znikną wszystkie operacje z tego pliku: <b>{summary.count}</b>.
            </p>
            {summary.linked > 0 ? (
              <p className="rounded-md border border-amber-400/50 bg-amber-50 p-2 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                {summary.linked} z nich jest rozliczonych. Rozliczenia zostaną cofnięte: faktury wrócą do „do zapłaty”,
                a przelewy do US/ZUS odepną się od zobowiązań.
              </p>
            ) : (
              <p className="text-muted-foreground">Żadna operacja z tego wyciągu nie jest rozliczona z fakturą.</p>
            )}
            <p className="text-muted-foreground">
              Użyj tego, gdy wgrano zły plik (np. zestawienie faktur albo wyciąg innej firmy). Poprawny wyciąg możesz
              potem wgrać jeszcze raz.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Anuluj
          </Button>
          <Button variant="destructive" onClick={remove} disabled={busy || !summary}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
            Usuń wyciąg
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
