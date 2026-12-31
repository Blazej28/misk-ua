'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, MessageSquare, Send, UserCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { APP_LOCALE } from '@/lib/country'
import { INVITE_STATUS_LABEL } from '@/lib/przeniesienie/client-core'

interface Invite {
  id: string
  owner_name: string | null
  email: string | null
  phone: string | null
  status: string
  email_sent: boolean
  /** Wiadomość na telefon wysłana – od 17.12.2026 WhatsApp (nazwa kolumny z czasów SMS) */
  sms_sent: boolean
  claimed_name: string | null
  claimed_email: string | null
  claimed_phone: string | null
  claimed_at: string | null
  created_at: string
  expires_at: string
}

const pl = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : ''

/**
 * Panel Bomba → „Klient w MiSK”: zaproszenie właściciela (e-mail / WhatsApp) i potwierdzenie osoby, która kliknęła link.
 * Gdy firma ma już Właściciela, karta tylko to pokazuje (kolejne osoby zaprasza on w Dostępach firmy).
 */
export function OwnerInviteCard({
  companyId,
  onlyWithoutOwner = false,
}: {
  companyId: string
  /** Karta klienta: gdy właściciel ma już konto, nic nie pokazuje */
  onlyWithoutOwner?: boolean
}) {
  const [data, setData] = useState<{ invites: Invite[]; hasOwner: boolean } | null>(null)
  const [hidden, setHidden] = useState(false)
  const [f, setF] = useState({ owner_name: '', email: '', phone: '' })
  const [busy, setBusy] = useState('')

  const load = useCallback(() => {
    api<{ invites: Invite[]; hasOwner: boolean }>(`/api/przeniesienie/zaproszenia?companyId=${companyId}`)
      .then(r => {
        setData(r)
        setHidden(false)
      })
      .catch(e => {
        // Osoba bez roli Księgowa / Właściciel nie zaprasza – karta znika
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) toast.error((e as Error).message)
        setHidden(true)
      })
  }, [companyId])
  useEffect(load, [load])

  if (hidden || !data || (onlyWithoutOwner && data.hasOwner)) return null

  const send = async () => {
    setBusy('send')
    try {
      const r = await api<{ emailSent: boolean; whatsappSent: boolean; whatsappLink: string | null }>(
        '/api/przeniesienie/zaproszenia',
        { method: 'POST', body: JSON.stringify({ company_id: companyId, ...f }) },
      )
      const how = [r.emailSent && 'e-mailem', r.whatsappSent && 'na WhatsApp'].filter(Boolean).join(' i ')
      toast.success(how ? `Zaproszenie wysłane ${how}` : 'Zaproszenie zapisane', {
        ...(r.whatsappLink
          ? { action: { label: 'Wyślij przez WhatsApp', onClick: () => window.open(r.whatsappLink!, '_blank') } }
          : {}),
        duration: 10000,
      })
      setF({ owner_name: '', email: '', phone: '' })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const act = async (id: string, action: 'confirm' | 'reject' | 'revoke') => {
    setBusy(id + action)
    try {
      await api('/api/przeniesienie/zaproszenia', {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, id, action }),
      })
      toast.success(
        action === 'confirm'
          ? 'Potwierdzone – klient ma dostęp do swojej firmy'
          : action === 'reject'
            ? 'Zgłoszenie odrzucone'
            : 'Zaproszenie wycofane',
      )
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const active = data.invites.filter(i => ['pending', 'claimed'].includes(i.status))

  return (
    <Card className="border-orange-300/60">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <UserCheck className="h-5 w-5 text-orange-700 dark:text-orange-400" /> Klient w MiSK
        </CardTitle>
        <CardDescription>
          {data.hasOwner
            ? 'Właściciel ma już konto w tej firmie. Kolejne osoby zaprasza on w Firma → Dostępy firmy.'
            : 'Klient może nie mieć konta: prowadzisz jego firmę bez zmian. Jeśli chce podglądać swoje dokumenty, zaproś go. Gdy założy konto na e-mail z zaproszenia, wejdzie od razu. Inne konto potwierdza biuro.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {active.map(i => (
          <div key={i.id} className="rounded-xl border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={i.status === 'claimed' ? 'default' : 'secondary'}
                className={i.status === 'claimed' ? 'bg-amber-700 hover:bg-amber-700' : ''}
              >
                {INVITE_STATUS_LABEL[i.status] ?? i.status}
              </Badge>
              <span className="text-xs text-muted-foreground">{pl(i.created_at)}</span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {[i.owner_name, i.email, i.phone].filter(Boolean).join(' · ')}
              {i.email && (i.email_sent ? ' · e-mail wysłany' : ' · e-mail nie poszedł')}
              {i.phone && (i.sms_sent ? ' · WhatsApp wysłany' : ' · WhatsApp do wysłania z telefonu')}
            </div>
            {i.status === 'claimed' && (
              <div className="mt-2 space-y-2 rounded-lg bg-amber-500/10 p-2">
                <p>
                  Zgłosił(a) się: <strong>{i.claimed_name}</strong> ({i.claimed_email}
                  {i.claimed_phone ? `, ${i.claimed_phone}` : ''}) – {pl(i.claimed_at)}. Czy to właściciel tej firmy?
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => act(i.id, 'confirm')} disabled={busy !== ''}>
                    {busy === i.id + 'confirm' ? (
                      <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="mr-1 h-4 w-4" />
                    )}
                    Tak, potwierdzam – daj dostęp
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => act(i.id, 'reject')} disabled={busy !== ''}>
                    <X className="mr-1 h-4 w-4" /> To nie ta osoba
                  </Button>
                </div>
              </div>
            )}
            {i.status === 'pending' && (
              <Button
                size="sm"
                variant="ghost"
                className="mt-1 h-7 px-2"
                onClick={() => act(i.id, 'revoke')}
                disabled={busy !== ''}
              >
                Wycofaj zaproszenie
              </Button>
            )}
          </div>
        ))}

        {!data.hasOwner && (
          <div className="space-y-2">
            <Input
              value={f.owner_name}
              onChange={e => setF(x => ({ ...x, owner_name: e.target.value }))}
              placeholder="Imię i nazwisko właściciela"
            />
            <Input
              type="email"
              value={f.email}
              onChange={e => setF(x => ({ ...x, email: e.target.value }))}
              placeholder="E-mail"
            />
            <Input
              type="tel"
              value={f.phone}
              onChange={e => setF(x => ({ ...x, phone: e.target.value }))}
              placeholder="Telefon (WhatsApp, gdy nie ma e-maila)"
            />
            <Button
              className="w-full bg-orange-700 hover:bg-orange-800"
              onClick={send}
              disabled={busy !== '' || (!f.email.trim() && !f.phone.trim())}
            >
              {busy === 'send' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : f.email.trim() ? (
                <Send className="mr-2 h-4 w-4" />
              ) : (
                <MessageSquare className="mr-2 h-4 w-4" />
              )}
              {active.length ? 'Wyślij nowe zaproszenie' : 'Wyślij zaproszenie'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
