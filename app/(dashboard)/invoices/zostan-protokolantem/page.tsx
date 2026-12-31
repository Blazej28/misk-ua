'use client'

import { useCallback, useEffect, useState } from 'react'
import { Copy, Loader2, MessageSquare, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { api } from '@/lib/http/client'
import { ListHeader } from '@/components/invoicing/list-layout'
import { plDateShort } from '@/lib/invoicing/site-protocols'
import { SubcontractorSearch } from '@/components/protocols/subcontractor-search'

interface Offer {
  id: string
  writer_name: string
  target_name: string | null
  target_nip: string | null
  target_email: string | null
  site: string | null
  status: 'pending' | 'accepted'
  expired: boolean
  accepted_company: string | null
  created_at: string
  accepted_at: string | null
  invite_url: string | null
}

const EMPTY = {
  target_name: '',
  target_nip: '',
  target_email: '',
  site: '',
  contract_number: '',
  note: '',
  writer_name: '',
}

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('Skopiowano link')
  } catch {
    window.prompt('Skopiuj link:', text)
  }
}

const whatsapp = (text: string) => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')

/**
 * „Zostań protokolantem firmy”: zleceniodawca prosi swojego podwykonawcę o prawo sporządzania jego protokołów.
 * Podwykonawca przyjmuje prośbę z linku – potem tylko zatwierdza protokoły i wystawia faktury.
 */
export default function BecomeWriterPage() {
  const { activeCompany } = useApp()
  const { currentUser } = useAuth()
  const companyId = activeCompany?.id
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<{
    invite_url: string
    whatsapp_text: string
    emailed: boolean
    target: string
  } | null>(null)
  const [offers, setOffers] = useState<Offer[] | null>(null)

  const load = useCallback(() => {
    if (!companyId) return
    api<{ offers: Offer[] }>(`/api/invoicing/writer-offers?company_id=${companyId}`)
      .then(r => setOffers(r.offers))
      .catch(e => {
        toast.error((e as Error).message)
        setOffers([])
      })
  }, [companyId])
  useEffect(load, [load])

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!companyId) return
    setBusy(true)
    try {
      const r = await api<{ invite_url: string; whatsapp_text: string; emailed: boolean }>(
        `/api/invoicing/writer-offers`,
        {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, ...form, writer_name: form.writer_name || currentUser?.name }),
        },
      )
      setCreated({ ...r, target: form.target_name })
      setForm(EMPTY)
      if (r.emailed) toast.success(`Wysłano prośbę na ${form.target_email}`)
      load()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (o: Offer) => {
    if (!window.confirm(`Anulować prośbę do ${o.target_name ?? 'podwykonawcy'}? Link przestanie działać.`)) return
    try {
      await api(`/api/invoicing/writer-offers/${o.id}`, { method: 'DELETE' })
      setOffers(prev => (prev ?? []).filter(x => x.id !== o.id))
      toast.success('Prośba anulowana')
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <ListHeader
        title="Zostań protokolantem firmy"
        subtitle="Twój podwykonawca nie musi sam robić protokołów. Wyślij mu prośbę – po jej przyjęciu Ty sporządzasz i przesyłasz protokoły w jego firmie, a on tylko je zatwierdza i wystawia fakturę."
        actions={null}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nowa prośba do podwykonawcy</CardTitle>
          <CardDescription>
            Dostaniesz link do wysłania e-mailem, WhatsAppem albo SMS-em. Podwykonawca (właściciel albo administrator
            swojej firmy) klika „Przyjmij” – nie musi niczego ustawiać. Jeśli nie ma konta w MiSK, założy je przy
            okazji.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" autoComplete="off">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Szukaj w swoich firmach i kontrahentach (nazwa albo ЄДРПОУ/РНОКПП)</Label>
              {companyId && (
                <SubcontractorSearch
                  companyId={companyId}
                  onPick={c =>
                    setForm(f => ({
                      ...f,
                      target_name: c.name,
                      target_nip: c.nip ?? '',
                      target_email: c.email ?? f.target_email,
                    }))
                  }
                />
              )}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="wo-name">Firma podwykonawcy *</Label>
              <Input
                id="wo-name"
                value={form.target_name}
                onChange={set('target_name')}
                placeholder="np. Kowalski Usługi Budowlane"
                required
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-nip">Kod ЄДРПОУ lub РНОКПП podwykonawcy</Label>
              <Input
                id="wo-nip"
                value={form.target_nip}
                onChange={set('target_nip')}
                inputMode="numeric"
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-email">E-mail podwykonawcy (wyślemy link)</Label>
              <Input
                id="wo-email"
                type="email"
                value={form.target_email}
                onChange={set('target_email')}
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-site">Budowa / projekt</Label>
              <Input id="wo-site" value={form.site} onChange={set('site')} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-contract">Numer umowy</Label>
              <Input
                id="wo-contract"
                value={form.contract_number}
                onChange={set('contract_number')}
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="wo-writer">Protokoły będzie sporządzać</Label>
              <Input
                id="wo-writer"
                value={form.writer_name}
                onChange={set('writer_name')}
                placeholder={currentUser?.name ?? ''}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Protokolantem zostaje Twoje konto ({currentUser?.email}). Puste pole = Twoje imię i nazwisko.
              </p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="wo-note">Wiadomość do podwykonawcy (opcjonalnie)</Label>
              <Textarea id="wo-note" rows={2} value={form.note} onChange={set('note')} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy || !form.target_name.trim()}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Utwórz
                link z prośbą
              </Button>
            </div>
          </form>

          {created && (
            <div className="mt-4 space-y-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm dark:bg-emerald-950/30">
              <p className="font-medium">
                Prośba do {created.target} gotowa{created.emailed ? ' i wysłana e-mailem' : ''}. Wyślij link
                podwykonawcy:
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  readOnly
                  value={created.invite_url}
                  className="h-9 flex-1 bg-background text-xs"
                  onFocus={e => e.target.select()}
                />
                <Button size="sm" variant="outline" onClick={() => copy(created.invite_url)}>
                  <Copy className="mr-1.5 h-4 w-4" /> Kopiuj link
                </Button>
                <Button size="sm" variant="outline" onClick={() => whatsapp(created.whatsapp_text)}>
                  <MessageSquare className="mr-1.5 h-4 w-4" /> Wyślij WhatsAppem
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wysłane prośby</CardTitle>
          <CardDescription>
            Po przyjęciu prośby protokoły tej firmy znajdziesz w menu → „Moje protokoły (protokolant)”.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {!offers ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : offers.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nie wysłano jeszcze żadnej prośby.</p>
          ) : (
            offers.map(o => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{o.accepted_company ?? o.target_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {o.writer_name}
                    {o.site ? ` · ${o.site}` : ''} · {plDateShort(o.created_at)}
                  </div>
                </div>
                {o.status === 'accepted' ? (
                  <Badge className="bg-emerald-700 hover:bg-emerald-800">Przyjęta – jesteś protokolantem</Badge>
                ) : o.expired ? (
                  <Badge variant="secondary">Link wygasł</Badge>
                ) : (
                  <Badge variant="outline">Czeka na przyjęcie</Badge>
                )}
                {o.status === 'pending' && !o.expired && o.invite_url && (
                  <Button size="sm" variant="ghost" onClick={() => copy(o.invite_url!)} title="Kopiuj link">
                    <Copy className="h-4 w-4" />
                  </Button>
                )}
                {o.status === 'pending' && (
                  <Button size="sm" variant="ghost" onClick={() => cancel(o)} title="Anuluj prośbę">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
