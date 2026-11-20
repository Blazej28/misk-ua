'use client'

import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/**
 * Usunięcie firmy z listy przez właściciela lub administratora firmy. Dane zostają w bazie,
 * a superadmin decyduje, co z nimi zrobić.
 */
export function DeleteCompanyButton({
  company,
  onDeleted,
  variant = 'icon',
}: {
  company: { id: string; name: string }
  onDeleted: () => void
  variant?: 'icon' | 'full'
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/company/${encodeURIComponent(company.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || 'Nie udało się usunąć firmy')
      toast.success(`Usunięto ${company.name} z listy`)
      setOpen(false)
      onDeleted()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się usunąć firmy')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {variant === 'icon' ? (
        <Button
          variant="ghost"
          size="sm"
          className="flex-shrink-0 text-muted-foreground hover:text-destructive"
          title="Usuń firmę z listy"
          onClick={e => {
            e.stopPropagation()
            setOpen(true)
          }}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      ) : (
        <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setOpen(true)}>
          <Trash2 className="h-4 w-4 mr-2" />
          Usuń firmę
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onClick={e => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Usunąć {company.name}?</DialogTitle>
            <DialogDescription>
              Firma zniknie z Twojej listy i z list wszystkich osób, które mają do niej dostęp. Faktury i dokumenty
              nie zostaną skasowane od razu: przechowujemy je co najmniej 30 dni, a o ich dalszym losie decyduje
              administrator serwisu. Jeśli zmienisz zdanie, napisz do nas, a przywrócimy firmę.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-reason">Powód (opcjonalnie)</Label>
            <Textarea
              id="delete-reason"
              value={reason}
              maxLength={500}
              placeholder="Np. zamknięcie działalności, firma dodana podwójnie"
              onChange={e => setReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Anuluj
            </Button>
            <Button variant="destructive" onClick={submit} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Usuń z listy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
