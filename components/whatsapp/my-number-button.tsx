'use client'

import { useEffect, useState } from 'react'
import { Copy, Loader2, Phone } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PHONE_T } from '@/lib/auth/auth-texts'

export interface PendingPhoneView {
  phone: string
  code: string
  message: string
  expiresAt: string
  waHref: string | null
  miskNumber: string | null
}

/** Instrukcja potwierdzenia numeru: z tego telefonu wyślij na WhatsApp MiSKI wiadomość „KOD 123456”. */
export function PendingPhoneNote({ pending, who }: { pending: PendingPhoneView; who?: string }) {
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm space-y-2 dark:bg-amber-950/30">
      <p>
        Numer <strong>{pending.phone}</strong> czeka na potwierdzenie. {who ? `${who} musi` : 'Musisz'} wysłać <strong>z tego telefonu</strong> na
        WhatsApp MiSKI{pending.miskNumber ? ` (${pending.miskNumber})` : ''} wiadomość:
      </p>
      <div className="flex items-center gap-2">
        <code className="rounded bg-background px-2 py-1 text-base font-semibold tracking-wider">{pending.message}</code>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          onClick={() => navigator.clipboard?.writeText(pending.message).then(() => toast.success('Skopiowano'), () => undefined)}
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
        {pending.waHref && (
          <a href={pending.waHref} target="_blank" rel="noopener noreferrer" className="text-xs underline">
            Otwórz WhatsApp
          </a>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Kod jest ważny 24 godziny. Dzięki temu nikt nie podepnie do konta cudzego numeru.
      </p>
    </div>
  )
}

/** Przycisk „Mój numer WhatsApp”: każdy użytkownik sam dopisuje numer, z którego pisze do aplikacji. */
export function MyWhatsAppNumberButton() {
  const [phone, setPhone] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingPhoneView | null>(null)
  // Prośba o numer, który ma już inne konto: czeka na zgodę właściciela albo została odrzucona
  const [claim, setClaim] = useState<{ phone: string; status: 'pending' | 'rejected' } | null>(null)
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = () =>
    fetch('/api/me/phone', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { phone: null }))
      .then(d => {
        setPhone(d.phone ?? '')
        setPending(d.pending ?? null)
        setClaim(d.claim ?? null)
      })
      .catch(() => setPhone(''))

  useEffect(() => {
    load()
  }, [])

  // Okno otwarte z numerem do potwierdzenia: co kilka sekund sprawdzamy, czy kod już doszedł
  useEffect(() => {
    if (!open || !pending) return
    const t = setInterval(() => {
      fetch('/api/me/phone', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!d) return
          if (!d.pending && d.phone) {
            setPhone(d.phone)
            setPending(null)
            setOpen(false)
            toast.success('Numer WhatsApp potwierdzony')
          }
        })
        .catch(() => undefined)
    }, 5000)
    return () => clearInterval(t)
  }, [open, pending])

  const save = async () => {
    setSaving(true)
    try {
      const r = await fetch('/api/me/phone', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: draft }),
      })
      const d = await r.json().catch(() => ({}))
      if (r.status === 409) load()
      if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
      setPhone(d.phone ?? '')
      setPending(d.pending ?? null)
      if (d.pending) return
      setOpen(false)
      toast.success(d.phone ? 'Zapisano Twój numer WhatsApp' : 'Usunięto numer WhatsApp')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const cancelPending = async () => {
    await fetch('/api/me/phone', { method: 'DELETE' }).catch(() => undefined)
    setPending(null)
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        onClick={() => {
          setDraft(pending?.phone ?? phone ?? '')
          setOpen(true)
        }}
      >
        <Phone className="h-3 w-3 mr-1" />
        {phone === null ? 'Mój numer' : pending ? 'Potwierdź mój numer' : phone ? `Mój numer: ${phone}` : 'Dodaj mój numer'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mój numer WhatsApp</DialogTitle>
            <DialogDescription>
              Pisząc z tego numeru na WhatsApp aplikacji, rozmawiasz jako Ty: odpowiedzi dotyczą Twoich firm, a przysłane dokumenty
              trafiają do właściwej firmy. Nowy numer trzeba potwierdzić wiadomością z kodem wysłaną z tego telefonu.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="my-phone">Numer telefonu</Label>
            <Input id="my-phone" type="tel" placeholder="+48 600 123 456" value={draft} onChange={e => setDraft(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              {phone ? `Obecny numer: ${phone}. ` : ''}Puste pole usuwa numer.
            </p>
          </div>
          {pending && <PendingPhoneNote pending={pending} />}
          {!pending && claim && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
              {claim.status === 'pending' ? PHONE_T.claimPendingNote(claim.phone) : PHONE_T.claimRejectedNote(claim.phone)}
            </p>
          )}
          <DialogFooter>
            {pending && (
              <Button variant="ghost" onClick={cancelPending} disabled={saving}>
                Anuluj potwierdzanie
              </Button>
            )}
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Zamknij
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {pending ? 'Wyślij nowy kod' : 'Zapisz'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
