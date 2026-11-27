'use client'

import { useCallback, useEffect, useState } from 'react'
import { Copy, Loader2, RefreshCw, UserMinus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/components/invoicing/api'

interface Writer {
  id: string
  name: string
  email: string | null
  defaults: Record<string, string>
  status: 'invited' | 'active'
  invite_url: string | null
  users: { email: string; name: string } | null
}

const copy = async (url: string) => {
  await navigator.clipboard.writeText(url).catch(() => undefined)
  toast.success('Skopiowano link zaproszenia', { description: url })
}

/** Protokolanci firmy: zaproszenie linkiem, nowy link, odebranie dostępu. */
export function ProtocolWritersPanel({ companyId }: { companyId: string }) {
  const [writers, setWriters] = useState<Writer[] | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', client_name: '', client_nip: '', client_representative: '', site: '', contract_number: '' })

  const load = useCallback(() => {
    api<{ writers: Writer[] }>(`/api/invoicing/protocol-writers?company_id=${companyId}`)
      .then(r => setWriters(r.writers))
      .catch(e => {
        toast.error((e as Error).message)
        setWriters([])
      })
  }, [companyId])
  useEffect(load, [load])

  const invite = async () => {
    setBusy(true)
    try {
      const { name, email, ...defaults } = form
      const r = await api<{ invite_url: string }>('/api/invoicing/protocol-writers', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, name, email, defaults }),
      })
      await copy(r.invite_url)
      setOpen(false)
      setForm({ name: '', email: '', client_name: '', client_nip: '', client_representative: '', site: '', contract_number: '' })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const newLink = async (w: Writer) => {
    try {
      const r = await api<{ invite_url: string }>(`/api/invoicing/protocol-writers/${w.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'new_link' }) })
      await copy(r.invite_url)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const revoke = async (w: Writer) => {
    if (!window.confirm(`Odebrać dostęp osobie ${w.name}? Jej protokoły zostaną w firmie, ale nie będzie mogła ich już oglądać ani wystawiać nowych.`)) return
    try {
      await api(`/api/invoicing/protocol-writers/${w.id}`, { method: 'DELETE' })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const f = (k: keyof typeof form, label: string, placeholder?: string) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input value={form[k]} placeholder={placeholder} onChange={e => setForm({ ...form, [k]: e.target.value })} />
    </div>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Protokolanci</CardTitle>
          <CardDescription>
            Osoba z linkiem zakłada konto (albo loguje się swoim) i widzi tylko formularz protokołu, swoje protokoły i faktury do nich. Nie widzi
            żadnych innych danych firmy.
          </CardDescription>
        </div>
        <Button onClick={() => setOpen(true)}>
          <UserPlus className="mr-1.5 h-4 w-4" /> Zaproś protokolanta
        </Button>
      </CardHeader>
      <CardContent>
        {!writers ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : !writers.length ? (
          <p className="text-sm text-muted-foreground">Nie ma jeszcze protokolantów.</p>
        ) : (
          <ul className="divide-y">
            {writers.map(w => (
              <li key={w.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{w.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {w.users?.email ?? w.email ?? ''}
                    {w.defaults?.client_name ? ` · ${w.defaults.client_name}` : ''}
                  </div>
                </div>
                {w.status === 'active' ? <Badge>Aktywny</Badge> : <Badge variant="secondary">Zaproszony</Badge>}
                {w.status === 'invited' && w.invite_url && (
                  <Button variant="outline" size="sm" onClick={() => copy(w.invite_url!)}>
                    <Copy className="mr-1 h-4 w-4" /> Kopiuj link
                  </Button>
                )}
                {w.status === 'invited' && (
                  <Button variant="ghost" size="sm" onClick={() => newLink(w)} title="Nowy link (stary przestanie działać)">
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => revoke(w)} title="Odbierz dostęp">
                  <UserMinus className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Zaproś protokolanta</DialogTitle>
            <DialogDescription>Dostaniesz link do wysłania tej osobie (SMS, e-mail, WhatsApp). Dane zleceniodawcy i budowy podpowiemy w jej formularzu.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {f('name', 'Imię i nazwisko', 'np. Jan Kowalski')}
            {f('email', 'E-mail (opcjonalnie)')}
            {f('client_name', 'Firma zleceniodawcy', 'np. Przykład Usługi Budowlane')}
            {f('client_nip', 'NIP zleceniodawcy')}
            {f('client_representative', 'Przedstawiciel zleceniodawcy')}
            {f('site', 'Budowa', 'np. Osiedle Słoneczne')}
            {f('contract_number', 'Umowa nr')}
          </div>
          <DialogFooter>
            <Button disabled={busy || !form.name.trim()} onClick={invite}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Utwórz link i skopiuj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
