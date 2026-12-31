'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from './api'

interface EmailSettings {
  email_subject: string
  email_body: string
  email_reply_to: string
  email_copy_to_self: boolean
  reminders_enabled: boolean
  reminder_before_days: number
  reminder_after_days: number[] | string
  reminder_subject: string
  reminder_body: string
  seller_email: string
}
interface Loaded {
  configured: boolean
  defaults: Record<'invoice' | 'reminder', { subject: string; body: string }>
  variables: [string, string][]
  settings: EmailSettings
}

/** Ustawienia faktur → zakładka „E-mail i przypomnienia”. */
export function EmailSettingsTab({ companyId }: { companyId: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [s, setS] = useState<EmailSettings | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api<Loaded>(`/api/invoicing/settings/email?company_id=${companyId}`)
      .then(r => {
        setData(r)
        setS({ ...r.settings, reminder_after_days: (r.settings.reminder_after_days as number[]).join(', ') })
      })
      .catch(e => toast.error((e as Error).message))
  }, [companyId])

  if (!data || !s) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const set = <K extends keyof EmailSettings>(k: K, v: EmailSettings[K]) => setS(p => (p ? { ...p, [k]: v } : p))

  const save = async () => {
    setSaving(true)
    try {
      await api('/api/invoicing/settings/email', {
        method: 'PUT',
        body: JSON.stringify({ ...s, company_id: companyId }),
      })
      toast.success('Zapisano')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {!data.configured && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          Wysyłka e-maili czeka na konfigurację: w Vercel trzeba dodać zmienne <b>RESEND_API_KEY</b> i <b>EMAIL_FROM</b>{' '}
          (konto Resend z zweryfikowaną domeną). Ustawienia poniżej można zapisać już teraz.
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">E-mail z fakturą</CardTitle>
          <CardDescription>
            Puste pole = tekst domyślny. Zmienne:{' '}
            {data.variables.map(([v, d]) => (
              <span key={v} className="mr-2 whitespace-nowrap" title={d}>
                <code>{v}</code>
              </span>
            ))}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Odpowiedzi kieruj na adres</Label>
              <Input
                aria-label="Odpowiedzi kieruj na adres"
                value={s.email_reply_to}
                placeholder={s.seller_email || 'np. biuro@firma.pl'}
                onChange={e => set('email_reply_to', e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 pt-6 text-sm">
              <Switch checked={s.email_copy_to_self} onCheckedChange={v => set('email_copy_to_self', v)} />
              Wysyłaj kopię na e-mail sprzedawcy
            </label>
          </div>
          <div className="space-y-1.5">
            <Label>Temat</Label>
            <Input
              aria-label="Temat"
              value={s.email_subject}
              placeholder={data.defaults.invoice.subject}
              onChange={e => set('email_subject', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Treść</Label>
            <Textarea
              aria-label="Treść"
              rows={8}
              value={s.email_body}
              placeholder={data.defaults.invoice.body}
              onChange={e => set('email_body', e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Automatyczne przypomnienia o płatności</CardTitle>
          <CardDescription>
            Codziennie rano sprawdzamy niezapłacone faktury z e-mailem nabywcy i wysyłamy przypomnienie przed terminem i
            w wybrane dni po terminie (najwyżej jedno dziennie). Przypomnienia można wyłączyć na pojedynczej fakturze.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={s.reminders_enabled} onCheckedChange={v => set('reminders_enabled', v)} />
            Włącz automatyczne przypomnienia
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Dni przed terminem (0 = bez)</Label>
              <Input
                aria-label="Dni przed terminem (0 = bez)"
                type="number"
                min={0}
                max={60}
                value={s.reminder_before_days}
                onChange={e => set('reminder_before_days', Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Dni po terminie (oddziel przecinkami)</Label>
              <Input
                aria-label="Dni po terminie (oddziel przecinkami)"
                value={String(s.reminder_after_days)}
                onChange={e => set('reminder_after_days', e.target.value)}
                placeholder="1, 7, 14"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Temat przypomnienia</Label>
            <Input
              aria-label="Temat przypomnienia"
              value={s.reminder_subject}
              placeholder={data.defaults.reminder.subject}
              onChange={e => set('reminder_subject', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Treść przypomnienia</Label>
            <Textarea
              aria-label="Treść przypomnienia"
              rows={8}
              value={s.reminder_body}
              placeholder={data.defaults.reminder.body}
              onChange={e => set('reminder_body', e.target.value)}
            />
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Zapisz
        </Button>
      </div>
    </div>
  )
}
