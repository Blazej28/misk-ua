'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { Link2, Loader2, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from './api'

type Kind = 'invoice' | 'reminder' | 'demand'

const KIND_LABEL: Record<Kind, string> = {
  invoice: 'Faktura',
  reminder: 'Przypomnienie o płatności',
  demand: 'Wezwanie do zapłaty',
}

interface Prepared {
  configured: boolean
  to: string
  cc: string
  subject: string
  body: string
  link: string
  history: {
    id: string
    kind: Kind
    to_email: string
    subject: string
    status: string
    error: string | null
    created_at: string
  }[]
}

/** Kopiuje do schowka link do faktury (podgląd i pobranie faktury z protokołem odbioru). */
export async function copyInvoiceShareLink(invoiceId: string) {
  try {
    const r = await api<{ url: string }>(`/api/invoicing/invoices/${invoiceId}/share`, { method: 'POST' })
    await navigator.clipboard.writeText(r.url).catch(() => undefined)
    toast.success('Skopiowano link: faktura z protokołem odbioru', { description: r.url })
  } catch (e) {
    toast.error((e as Error).message)
  }
}

/** Przyciski „E-mail” i „Link” na fakturze oraz okno wysyłki z historią. */
export function InvoiceEmailActions({
  invoiceId,
  unpaid,
  onSent,
}: {
  invoiceId: string
  unpaid: boolean
  onSent?: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Mail className="mr-2 h-4 w-4" /> E-mail
      </Button>
      <Button
        variant="outline"
        onClick={() => copyInvoiceShareLink(invoiceId)}
        title="Jeden link dla odbiorcy: podgląd i pobranie tej faktury oraz dołączonego protokołu odbioru, bez dostępu do niczego innego"
      >
        <Link2 className="mr-2 h-4 w-4" /> Wygeneruj link
      </Button>
      <InvoiceEmailDialog invoiceId={invoiceId} unpaid={unpaid} open={open} onOpenChange={setOpen} onSent={onSent} />
    </>
  )
}

/** Okno wysyłki faktury e-mailem (z historią wysyłek); sterowane z zewnątrz (strona faktury, menu na liście). */
export function InvoiceEmailDialog({
  invoiceId,
  unpaid,
  open,
  onOpenChange: setOpen,
  onSent,
}: {
  invoiceId: string
  unpaid: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onSent?: () => void
}) {
  const [kind, setKind] = useState<Kind>('invoice')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [p, setP] = useState<Prepared | null>(null)
  const [form, setForm] = useState({ to: '', cc: '', subject: '', body: '' })

  const prepare = async (k: Kind) => {
    setKind(k)
    setLoading(true)
    try {
      const r = await api<Prepared>(`/api/invoicing/invoices/${invoiceId}/email?kind=${k}`)
      setP(r)
      setForm(f => ({ to: f.to || r.to, cc: f.cc || r.cc, subject: r.subject, body: r.body }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  // Każde otwarcie: świeży formularz i treść faktury
  useEffect(() => {
    if (!open) return
    setForm({ to: '', cc: '', subject: '', body: '' })
    void prepare('invoice')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoiceId])

  const send = async () => {
    setSending(true)
    try {
      await api(`/api/invoicing/invoices/${invoiceId}/email`, {
        method: 'POST',
        body: JSON.stringify({ kind, ...form }),
      })
      toast.success(`Wysłano: ${KIND_LABEL[kind].toLowerCase()}`)
      setOpen(false)
      onSent?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Wyślij e-mail</DialogTitle>
            <DialogDescription>
              Wiadomość zawiera link do podglądu i wydruku faktury. Po przyjęciu w KSeF dołączamy też plik XML
              e-faktury.
            </DialogDescription>
          </DialogHeader>
          {p && !p.configured && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              Wysyłka e-maili nie jest jeszcze włączona. Administrator musi dodać w Vercel zmienne RESEND_API_KEY i
              EMAIL_FROM.
            </div>
          )}
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>Rodzaj wiadomości</Label>
              <Select value={kind} onValueChange={v => prepare(v as Kind)}>
                <SelectTrigger aria-label="Rodzaj wiadomości">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="invoice">{KIND_LABEL.invoice}</SelectItem>
                  {unpaid && <SelectItem value="reminder">{KIND_LABEL.reminder}</SelectItem>}
                  {unpaid && <SelectItem value="demand">{KIND_LABEL.demand}</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Do</Label>
                <Input
                  aria-label="Do"
                  value={form.to}
                  placeholder="adres@firma.pl"
                  onChange={e => setForm({ ...form, to: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Kopia (opcjonalnie)</Label>
                <Input
                  aria-label="Kopia (opcjonalnie)"
                  value={form.cc}
                  onChange={e => setForm({ ...form, cc: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Temat</Label>
              <Input
                aria-label="Temat"
                value={form.subject}
                onChange={e => setForm({ ...form, subject: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Treść</Label>
              {loading ? (
                <div className="flex h-40 items-center justify-center text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : (
                <Textarea rows={10} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} />
              )}
            </div>
            {p && p.history.length > 0 && (
              <details className="rounded-md border p-2 text-xs">
                <summary className="cursor-pointer font-medium">Historia wysyłek ({p.history.length})</summary>
                <ul className="mt-2 space-y-1">
                  {p.history.map(h => (
                    <li key={h.id} className={h.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
                      {new Date(h.created_at).toLocaleString(APP_LOCALE)} · {KIND_LABEL[h.kind] ?? h.kind} ·{' '}
                      {h.to_email}
                      {h.status === 'failed' ? ` · błąd: ${h.error}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={send} disabled={sending || loading || !form.to.trim()}>
              {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
              Wyślij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
