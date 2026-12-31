'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CalendarClock, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { T } from '@/lib/bookings/texts'
import type { BookingSettings, Channel, Hours, ResourceKind } from '@/lib/bookings/core'

export interface ServiceRow {
  id: string
  name: string
  duration_min: number
  buffer_min: number
  price: number | null
  resource_ids: string[]
  active: boolean
  sort: number
}
export interface ResourceRow {
  id: string
  kind: ResourceKind
  name: string
  employee_id: string | null
  hours: Hours | null
  active: boolean
  sort: number
}
export interface Catalog {
  settings: BookingSettings
  services: ServiceRow[]
  resources: ResourceRow[]
  tire_storage: boolean
  employees: { id: string; name: string }[]
}
export interface ApptRow {
  id: string
  service_id: string | null
  service_name: string | null
  resource_id: string | null
  contractor_key: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  channel: Channel | null
  starts_at: string
  ends_at: string
  block_until: string
  status: 'confirmed' | 'done' | 'cancelled' | 'no_show'
  source: string
  token: string
  notes: string | null
  cancel_reason: string | null
  created_at: string
}
export interface TireRow {
  id: string
  starts_at: string
  duration_min: number
  status: string
  contact_name: string | null
  plate: string | null
  resource_id: string | null
}
export interface SlotRow {
  start: string
  resource_id: string | null
}
export interface MessageResult {
  status: 'sent' | 'manual' | 'failed' | 'duplicate' | 'pending_approval'
  channel: Channel
  manualLink?: string
  error?: string
}

const TABS = [
  { href: '/wizyty', label: T.tabs.calendar, exact: true },
  { href: '/wizyty/propozycje', label: T.tabs.offers },
  { href: '/wizyty/oczekujacy', label: T.tabs.waitlist },
  { href: '/wizyty/klienci', label: T.tabs.customers },
  { href: '/wizyty/ustawienia', label: T.tabs.settings },
]

export function BookingsHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: React.ReactNode
}) {
  const pathname = usePathname() ?? ''
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <CalendarClock className="h-6 w-6 text-primary" /> {title}
          </h1>
          {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <nav className="flex flex-wrap gap-1 border-b pb-2">
        {TABS.map(t => {
          const active = t.exact ? pathname === t.href : pathname.startsWith(t.href)
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`rounded-md px-3 py-1.5 text-sm ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
            >
              {t.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}

export function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">{children}</div>
}

export function MigrationNotice({ show }: { show?: boolean }) {
  if (!show) return null
  return (
    <Card className="border-amber-300 bg-amber-50 dark:bg-amber-500/10">
      <CardContent className="p-4 text-sm">{T.needsMigration}</CardContent>
    </Card>
  )
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

export const selectCls = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm'

/** Ustawienia, usługi i zasoby firmy (wspólne dla ekranów modułu). */
export function useCatalog(companyId: string | undefined) {
  const [data, setData] = useState<Catalog | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const load = useCallback(() => {
    if (!companyId) return
    api<Catalog>(`/api/wizyty/settings?company_id=${companyId}`)
      .then(setData)
      .catch((e: Error & { data?: { needsMigration?: boolean } }) => {
        if (e.data?.needsMigration) setNeedsMigration(true)
        else toast.error(e.message)
      })
  }, [companyId])
  useEffect(load, [load])
  return { data, needsMigration, reload: load }
}

/** Wynik wysyłki: wysłano / przycisk „Wyślij z telefonu” (WhatsApp/SMS bez własnej bramki firmy). */
export function MessageOutcome({ message, text }: { message: MessageResult | null | undefined; text?: string }) {
  if (!message) return null
  if (message.status === 'manual' && message.manualLink)
    return (
      <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-500/10">
        <p>{T.calendar.manualHint}</p>
        {text && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{text}</p>}
        <Button size="sm" asChild>
          <a href={message.manualLink} target="_blank" rel="noreferrer">
            <Send className="mr-1.5 h-4 w-4" /> {T.calendar.sendFromPhone} ({T.channel[message.channel]})
          </a>
        </Button>
      </div>
    )
  if (message.status === 'failed') return <p className="text-sm text-red-600">{message.error}</p>
  return (
    <p className="text-sm text-emerald-700">
      {T.calendar.sentOk} ({T.channel[message.channel]})
    </p>
  )
}

export function CustomerFields({
  v,
  set,
}: {
  v: { customer_name: string; customer_phone: string; customer_email: string; channel: Channel }
  set: (
    patch: Partial<{ customer_name: string; customer_phone: string; customer_email: string; channel: Channel }>,
  ) => void
}) {
  return (
    <>
      <Field label={T.calendar.customer}>
        <input className={selectCls} value={v.customer_name} onChange={e => set({ customer_name: e.target.value })} />
      </Field>
      <Field label={T.calendar.phone}>
        <input
          className={selectCls}
          inputMode="tel"
          value={v.customer_phone}
          onChange={e => set({ customer_phone: e.target.value })}
        />
      </Field>
      <Field label={T.calendar.email}>
        <input
          className={selectCls}
          type="email"
          value={v.customer_email}
          onChange={e => set({ customer_email: e.target.value })}
        />
      </Field>
      <Field label={T.calendar.channel}>
        <select className={selectCls} value={v.channel} onChange={e => set({ channel: e.target.value as Channel })}>
          {(['whatsapp', 'sms', 'email'] as Channel[]).map(c => (
            <option key={c} value={c}>
              {T.channel[c]}
            </option>
          ))}
        </select>
      </Field>
    </>
  )
}

export const emptyCustomer = {
  customer_name: '',
  customer_phone: '',
  customer_email: '',
  channel: 'whatsapp' as Channel,
}
