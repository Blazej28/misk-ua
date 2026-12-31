'use client'

import { useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/http/client'
import { CURRENCIES } from '@/lib/invoicing/nbu'
import { providerDef, type ServiceCost, type ServiceView } from '@/lib/it-projects/core'
import { SELECT_CLASS } from './service-dialog'

function FormDialog({
  title,
  description,
  submit,
  onSubmit,
  onClose,
  children,
}: {
  title: string
  description: string
  submit: string
  onSubmit: () => Promise<void>
  onClose: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async e => {
            e.preventDefault()
            setBusy(true)
            try {
              await onSubmit()
              onClose()
            } catch (err) {
              toast.error((err as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          {children}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {submit}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Anuluj
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Koszt i zużycie usługi w jednym miesiącu, wpisane ręcznie. */
export function CostDialog({
  projectId,
  service,
  month,
  cost,
  onClose,
  onSaved,
}: {
  projectId: string
  service: ServiceView
  month: string
  cost: ServiceCost | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const comma = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','))
  const [v, setV] = useState({
    month,
    amount: comma(cost?.amount),
    currency: cost?.currency ?? service.currency,
    usage_quantity: comma(cost?.usage_quantity),
    usage_unit: cost?.usage_unit ?? providerDef(service.provider).auto?.usage ?? '',
    note: cost?.note ?? '',
  })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(p => ({ ...p, [k]: e.target.value }))
  return (
    <FormDialog
      title={`Koszt: ${service.name}`}
      description={
        service.cost_mode === 'manual'
          ? 'Kwota za wybrany miesiąc i, jeśli chcesz, zużycie (np. tokeny).'
          : 'Kwota wpisana ręcznie zostaje i nie zmienia jej automat.'
      }
      submit="Zapisz koszt"
      onClose={onClose}
      onSubmit={async () => {
        await api(`/api/projects/${projectId}/services/${service.id}/costs`, { method: 'PUT', body: JSON.stringify(v) })
        toast.success('Zapisano koszt')
        await onSaved()
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="cost-month">Miesiąc</Label>
        <Input id="cost-month" type="month" required value={v.month} onChange={set('month')} />
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <div className="space-y-1">
          <Label htmlFor="cost-amount">Kwota</Label>
          <Input id="cost-amount" inputMode="decimal" required value={v.amount} onChange={set('amount')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cost-currency">Waluta</Label>
          <select id="cost-currency" className={SELECT_CLASS} value={v.currency} onChange={set('currency')}>
            {CURRENCIES.map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="cost-usage">Zużycie</Label>
          <Input
            id="cost-usage"
            inputMode="decimal"
            value={v.usage_quantity}
            onChange={set('usage_quantity')}
            placeholder="np. 1200000"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cost-unit">Jednostka</Label>
          <Input
            id="cost-unit"
            list="cost-units"
            value={v.usage_unit}
            onChange={set('usage_unit')}
            placeholder="np. tokeny"
          />
          <datalist id="cost-units">
            {['tokeny', 'GB', 'godziny', 'minuty', 'zapytania', 'SMS-y'].map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="cost-note">Uwagi</Label>
        <Input id="cost-note" value={v.note} onChange={set('note')} />
      </div>
    </FormDialog>
  )
}

/** Nowy klucz albo hasło usługi. */
export function SecretDialog({
  projectId,
  service,
  onClose,
  onSaved,
}: {
  projectId: string
  service: ServiceView
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [label, setLabel] = useState('')
  const [value, setValue] = useState('')
  return (
    <FormDialog
      title={`Dodaj klucz: ${service.name}`}
      description="Zapisujemy go zaszyfrowany. Zobaczy go tylko właściciel i administrator firmy."
      submit="Zapisz klucz"
      onClose={onClose}
      onSubmit={async () => {
        await api(`/api/projects/${projectId}/services/${service.id}/secrets`, {
          method: 'POST',
          body: JSON.stringify({ label, value }),
        })
        toast.success('Zapisano klucz')
        await onSaved()
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="secret-label">Nazwa</Label>
        <Input
          id="secret-label"
          required
          value={label}
          onChange={e => setLabel(e.target.value)}
          placeholder="np. hasło do panelu, klucz API"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="secret-value">Klucz albo hasło</Label>
        <Textarea
          id="secret-value"
          required
          rows={3}
          autoComplete="off"
          spellCheck={false}
          className="font-mono text-xs"
          value={value}
          onChange={e => setValue(e.target.value)}
        />
      </div>
    </FormDialog>
  )
}

/** „Zgłoś, czego brakuje”: prośba o nowy portal albo funkcję (trafia do zgłoszeń integracji w panelu MiSK). */
export function MissingDialog({
  companyId,
  email,
  onClose,
}: {
  companyId: string
  email: string
  onClose: () => void
}) {
  const [v, setV] = useState({ system_name: '', description: '', contact_email: email })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(p => ({ ...p, [k]: e.target.value }))
  return (
    <FormDialog
      title="Zgłoś, czego brakuje"
      description="Napisz, z jakiego portalu mamy pobierać koszty albo co jeszcze przydałoby się w projekcie."
      submit="Wyślij zgłoszenie"
      onClose={onClose}
      onSubmit={async () => {
        await api('/api/integrations/requests', {
          method: 'POST',
          body: JSON.stringify({
            ...v,
            description: `[Projekty informatyczne] ${v.description}`,
            priority: 'medium',
            company_id: companyId,
          }),
        })
        toast.success('Dziękujemy, zgłoszenie jest u nas')
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="miss-name">Portal albo funkcja</Label>
        <Input
          id="miss-name"
          required
          maxLength={200}
          value={v.system_name}
          onChange={set('system_name')}
          placeholder="np. Google Cloud"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="miss-desc">Co ma pokazywać</Label>
        <Textarea
          id="miss-desc"
          required
          maxLength={2000}
          rows={3}
          value={v.description}
          onChange={set('description')}
          placeholder="np. koszt miesiąca i liczbę zapytań"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="miss-email">E-mail do odpowiedzi</Label>
        <Input id="miss-email" type="email" required value={v.contact_email} onChange={set('contact_email')} />
      </div>
    </FormDialog>
  )
}
