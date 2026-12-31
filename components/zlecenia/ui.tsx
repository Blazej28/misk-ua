'use client'

import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { STATUS_LABEL, type OrderStatus } from '@/lib/service-orders/core'

/** Pola formularza przyjęcia i karty zlecenia (te same nazwy co w /api/zlecenia). */
export interface OrderForm {
  item_kind: 'vehicle' | 'device'
  item_name: string
  item_serial: string
  mileage: string
  accessories: string
  problem: string
  customer_name: string
  customer_phone: string
  customer_email: string
  customer_nip: string
  customer_address: string
  customer_postal_code: string
  customer_city: string
  received_on: string
  due_on: string
  technician: string
}

export const EMPTY_ORDER: OrderForm = {
  item_kind: 'vehicle',
  item_name: '',
  item_serial: '',
  mileage: '',
  accessories: '',
  problem: '',
  customer_name: '',
  customer_phone: '',
  customer_email: '',
  customer_nip: '',
  customer_address: '',
  customer_postal_code: '',
  customer_city: '',
  received_on: '',
  due_on: '',
  technician: '',
}

export const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

const TONE: Record<OrderStatus, string> = {
  received: 'bg-slate-100 text-slate-900',
  diagnosis: 'bg-sky-100 text-sky-900',
  waiting_approval: 'bg-amber-100 text-amber-900',
  waiting_parts: 'bg-amber-100 text-amber-900',
  in_progress: 'bg-blue-100 text-blue-900',
  ready: 'bg-emerald-100 text-emerald-900',
  released: 'bg-muted text-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground line-through',
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge variant="secondary" className={TONE[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  )
}

export function OrderFields({ value, onChange }: { value: OrderForm; onChange: (v: OrderForm) => void }) {
  const vehicle = value.item_kind === 'vehicle'
  const input = (k: keyof OrderForm, label: string, extra?: { type?: string; placeholder?: string }) => (
    <div className="space-y-1">
      <Label htmlFor={`zs-${k}`}>{label}</Label>
      <Input
        id={`zs-${k}`}
        type={extra?.type}
        placeholder={extra?.placeholder}
        value={value[k]}
        onChange={e => onChange({ ...value, [k]: e.target.value })}
      />
    </div>
  )
  const area = (k: keyof OrderForm, label: string) => (
    <div className="space-y-1 sm:col-span-3">
      <Label htmlFor={`zs-${k}`}>{label}</Label>
      <Textarea id={`zs-${k}`} rows={2} value={value[k]} onChange={e => onChange({ ...value, [k]: e.target.value })} />
    </div>
  )
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="zs-item_kind">Co przyjmujesz</Label>
          <select
            id="zs-item_kind"
            className={selectCls}
            value={value.item_kind}
            onChange={e => onChange({ ...value, item_kind: e.target.value as OrderForm['item_kind'] })}
          >
            <option value="vehicle">Auto</option>
            <option value="device">Sprzęt</option>
          </select>
        </div>
        {input('item_name', vehicle ? 'Marka i model' : 'Nazwa sprzętu', {
          placeholder: vehicle ? 'np. Skoda Octavia' : 'np. ekspres DeLonghi',
        })}
        {input('item_serial', vehicle ? 'Numer rejestracyjny' : 'Numer seryjny')}
        {vehicle && input('mileage', 'Przebieg (km)')}
        {input('received_on', 'Data przyjęcia', { type: 'date' })}
        {input('due_on', 'Termin odbioru', { type: 'date' })}
        {input('technician', 'Kto naprawia')}
        {area('problem', 'Usterka zgłoszona przez klienta')}
        {area('accessories', 'Stan i rzeczy przyjęte razem (np. kluczyki, ładowarka, rysy)')}
      </div>
      <p className="text-sm font-medium">Klient</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {input('customer_name', 'Imię i nazwisko albo firma')}
        {input('customer_phone', 'Telefon')}
        {input('customer_email', 'E-mail')}
        {input('customer_nip', 'NIP (gdy faktura na firmę)')}
        {input('customer_address', 'Ulica i numer')}
        {input('customer_postal_code', 'Kod pocztowy')}
        {input('customer_city', 'Miejscowość')}
      </div>
    </div>
  )
}
