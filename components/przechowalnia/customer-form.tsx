'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { Field, selectCls } from './ui'

export interface CustomerFormValue {
  kind: 'person' | 'company'
  name: string
  tax_id: string
  phone: string
  email: string
  address: string
  postal_code: string
  city: string
  price_season: string
  preferred_channel: 'sms' | 'email' | 'whatsapp'
  consent_reminders: boolean
  notes: string
  plate?: string
  make?: string
  model?: string
}

export const emptyCustomer = (): CustomerFormValue => ({
  kind: 'person',
  name: '',
  tax_id: '',
  phone: '',
  email: '',
  address: '',
  postal_code: '',
  city: '',
  price_season: '',
  preferred_channel: 'sms',
  consent_reminders: true,
  notes: '',
  plate: '',
  make: '',
  model: '',
})

/** Formularz klienta: nowy (z pierwszym pojazdem) albo zmiana danych. */
export function CustomerForm({
  companyId,
  initial,
  customerId,
  withVehicle,
  onSaved,
  onCancel,
}: {
  companyId: string
  initial?: Partial<CustomerFormValue>
  customerId?: string
  withVehicle?: boolean
  onSaved: (id: string) => void
  onCancel?: () => void
}) {
  const [v, setV] = useState<CustomerFormValue>({ ...emptyCustomer(), ...initial })
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof CustomerFormValue>(k: K, val: CustomerFormValue[K]) => setV(p => ({ ...p, [k]: val }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { ...v, price_season: v.price_season === '' ? null : v.price_season }
      if (customerId) {
        await api(`/api/przechowalnia/customers/${customerId}`, { method: 'PATCH', body: JSON.stringify(body) })
        toast.success(T.saved)
        onSaved(customerId)
      } else {
        const r = await api<{ id: string }>('/api/przechowalnia/customers', {
          method: 'POST',
          body: JSON.stringify({ ...body, company_id: companyId }),
        })
        toast.success(T.customers.created)
        onSaved(r.id)
      }
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Field label={T.customers.kind}>
        <select
          className={selectCls}
          value={v.kind}
          onChange={e => set('kind', e.target.value as 'person' | 'company')}
        >
          <option value="person">{T.customers.person}</option>
          <option value="company">{T.customers.company}</option>
        </select>
      </Field>
      <Field label={T.customers.name}>
        <Input required value={v.name} onChange={e => set('name', e.target.value)} />
      </Field>
      <Field label={T.customers.phone}>
        <Input type="tel" value={v.phone} onChange={e => set('phone', e.target.value)} />
      </Field>
      <Field label={T.customers.email}>
        <Input type="email" value={v.email} onChange={e => set('email', e.target.value)} />
      </Field>
      {v.kind === 'company' && (
        <Field label={T.customers.taxId}>
          <Input value={v.tax_id} onChange={e => set('tax_id', e.target.value)} />
        </Field>
      )}
      <Field label={T.customers.address}>
        <Input value={v.address} onChange={e => set('address', e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={T.customers.postal}>
          <Input value={v.postal_code} onChange={e => set('postal_code', e.target.value)} />
        </Field>
        <Field label={T.customers.city}>
          <Input value={v.city} onChange={e => set('city', e.target.value)} />
        </Field>
      </div>
      {withVehicle && (
        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
          <Field label={T.customers.plate}>
            <Input value={v.plate} onChange={e => set('plate', e.target.value.toUpperCase())} />
          </Field>
          <Field label={T.customers.make}>
            <Input value={v.make} onChange={e => set('make', e.target.value)} />
          </Field>
          <Field label={T.customers.model}>
            <Input value={v.model} onChange={e => set('model', e.target.value)} />
          </Field>
        </div>
      )}
      <Field label={T.customers.price} hint={T.customers.pricePh}>
        <Input inputMode="decimal" value={v.price_season} onChange={e => set('price_season', e.target.value)} />
      </Field>
      <Field label={T.customers.channel}>
        <select
          className={selectCls}
          value={v.preferred_channel}
          onChange={e => set('preferred_channel', e.target.value as CustomerFormValue['preferred_channel'])}
        >
          {(['sms', 'email', 'whatsapp'] as const).map(c => (
            <option key={c} value={c}>
              {T.channel[c]}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          checked={v.consent_reminders}
          onChange={e => set('consent_reminders', e.target.checked)}
        />{' '}
        {T.customers.consent}
      </label>
      <div className="sm:col-span-2">
        <Field label={T.customers.notes}>
          <Textarea rows={2} value={v.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {T.save}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {T.cancel}
          </Button>
        )}
      </div>
    </form>
  )
}
