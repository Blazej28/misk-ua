'use client'

import { useEffect, useState } from 'react'
import { Loader2, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { usePersonal } from '@/lib/personal/use-personal'

/** Zakładanie konta prywatnego: imię i nazwisko z konta, jedno kliknięcie. */
export function CreatePersonalDialog({
  open,
  onOpenChange,
  defaultName,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultName?: string
  onCreated?: () => void
}) {
  const { create } = usePersonal()
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const [f, ...rest] = (defaultName ?? '').trim().split(/\s+/)
    setFirst(f ?? '')
    setLast(rest.join(' '))
  }, [open, defaultName])

  const submit = async () => {
    setBusy(true)
    try {
      await create({ first_name: first, last_name: last })
      toast.success('Konto prywatne założone')
      onOpenChange(false)
      onCreated?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserRound className="h-5 w-5 text-primary" /> Załóż konto prywatne
          </DialogTitle>
          <DialogDescription>
            Konto prywatne nie jest związane z żadną firmą. Rozliczysz w nim własne PIT-37, PIT-38, PIT-36 i PIT-28,
            wgrasz PIT-11 i zobaczysz historię swoich zeznań. Między kontem prywatnym a firmowym przełączasz się u góry
            ekranu.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Imię</Label>
            <Input aria-label="Imię" value={first} onChange={e => setFirst(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Nazwisko</Label>
            <Input aria-label="Nazwisko" value={last} onChange={e => setLast(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Twoje prywatne dane widzisz tylko Ty. Nie widzi ich firma ani jej księgowa.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Załóż konto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
