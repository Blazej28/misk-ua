'use client'

import { useEffect, useState } from 'react'
import { Loader2, Phone } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Przycisk „Mój numer WhatsApp”: każdy użytkownik sam dopisuje numer, z którego pisze do aplikacji. */
export function MyWhatsAppNumberButton() {
  const [phone, setPhone] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/me/phone', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { phone: null }))
      .then(d => setPhone(d.phone ?? ''))
      .catch(() => setPhone(''))
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      const r = await fetch('/api/me/phone', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: draft }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
      setPhone(d.phone ?? '')
      setOpen(false)
      toast.success(d.phone ? 'Zapisano Twój numer WhatsApp' : 'Usunięto numer WhatsApp')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        onClick={() => {
          setDraft(phone ?? '')
          setOpen(true)
        }}
      >
        <Phone className="h-3 w-3 mr-1" />
        {phone === null ? 'Mój numer' : phone ? `Mój numer: ${phone}` : 'Dodaj mój numer'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mój numer WhatsApp</DialogTitle>
            <DialogDescription>
              Pisząc z tego numeru na WhatsApp aplikacji, rozmawiasz jako Ty: odpowiedzi dotyczą Twoich firm, a przysłane dokumenty
              trafiają do właściwej firmy.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="my-phone">Numer telefonu</Label>
            <Input id="my-phone" type="tel" placeholder="+48 600 123 456" value={draft} onChange={e => setDraft(e.target.value)} />
            <p className="text-xs text-muted-foreground">Puste pole usuwa numer.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
