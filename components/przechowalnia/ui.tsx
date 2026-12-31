'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CircleDot } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { T } from '@/lib/przechowalnia/texts'
import { locationCode, type Season, type SetStatus } from '@/lib/przechowalnia/core'
import type { TireReading } from '@/lib/przechowalnia/reading'

/** Typy wierszy z /api/przechowalnia/overview (po stronie przeglądarki). */
export interface SetListRow {
  id: string
  number: string
  customer_id: string
  vehicle_id: string | null
  season: Season
  with_rims: boolean
  quantity: number
  brand: string | null
  model: string | null
  size: string | null
  dot: string | null
  tread_mm: number[]
  condition: string
  rims: string
  tpms: boolean
  status: SetStatus
  location_id: string | null
  stored_at: string | null
  storage_until: string | null
  needs_replacement: boolean
  created_at: string
}
export interface CustomerListRow {
  id: string
  name: string
  phone: string | null
  email: string | null
  kind: 'person' | 'company'
  archived: boolean
  price_season: number | null
  preferred_channel: 'sms' | 'email' | 'whatsapp'
}
export interface VehicleRow {
  id: string
  customer_id: string
  plate: string
  make: string | null
  model: string | null
}
export interface LocationRow {
  id: string
  sector: string
  rack: string
  shelf: string
  capacity: number
  active: boolean
}
export interface Overview {
  sets: SetListRow[]
  customers: CustomerListRow[]
  vehicles: VehicleRow[]
  locations: LocationRow[]
  charges: {
    id: string
    customer_id: string
    amount: number
    status: string
    due_date: string | null
    paid_at: string | null
    created_at: string
  }[]
  appointments: AppointmentRow[]
  outbox: {
    id: string
    customer_id: string
    set_id: string | null
    kind: string
    channel: string
    to_address: string | null
    body: string
    created_at: string
    open_url: string | null
  }[]
  drafts?: DraftListRow[]
  today: string
  sms_configured: boolean
  needsMigration?: boolean
}
export interface DraftListRow {
  id: string
  user_name: string | null
  customer_id: string | null
  plate: string | null
  caption: string | null
  reading: TireReading
  photo_count: number
  created_at: string
}
export interface AppointmentRow {
  id: string
  customer_id: string | null
  set_id: string | null
  starts_at: string
  duration_min: number
  kind: 'swap' | 'storage' | 'release' | 'other'
  status: 'requested' | 'confirmed' | 'done' | 'cancelled'
  plate: string | null
  contact_name: string | null
  contact_phone: string | null
  source: 'app' | 'client'
  notes?: string | null
}

const TABS = [
  { href: '/przechowalnia', label: T.tabs.panel, exact: true },
  { href: '/przechowalnia/komplety', label: T.tabs.sets },
  { href: '/przechowalnia/klienci', label: T.tabs.customers },
  { href: '/przechowalnia/magazyn', label: T.tabs.warehouse },
  { href: '/przechowalnia/rozliczenia', label: T.tabs.charges },
  { href: '/przechowalnia/kalendarz', label: T.tabs.calendar },
  { href: '/przechowalnia/ustawienia', label: T.tabs.settings },
]

/** Nagłówek modułu z zakładkami (moduł ma własne menu, żeby działał też bez reszty programu). */
export function TiresHeader({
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
            <CircleDot className="h-6 w-6 text-primary" /> {title}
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

export function Stat({
  label,
  value,
  hint,
  danger,
}: {
  label: string
  value: string
  hint?: string
  danger?: boolean
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold ${danger ? 'text-red-600' : ''}`}>{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
}

const SEASON_CLASS: Record<Season, string> = {
  winter: 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200',
  summer: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200',
  all_season: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200',
}
export function SeasonBadge({ season }: { season: Season }) {
  return <Badge className={SEASON_CLASS[season]}>{T.season[season]}</Badge>
}

const STATUS_CLASS: Record<SetStatus, string> = {
  stored: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200',
  released: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200',
  disposed: 'bg-slate-100 text-slate-500',
}
export function StatusBadge({ status }: { status: SetStatus }) {
  return <Badge className={STATUS_CLASS[status]}>{T.status[status]}</Badge>
}

export function tiresText(s: Pick<SetListRow, 'quantity' | 'brand' | 'model' | 'size'>) {
  return [`${s.quantity} ${T.print.pieces}`, [s.brand, s.model].filter(Boolean).join(' '), s.size]
    .filter(Boolean)
    .join(' · ')
}

export function placeLabel(locations: LocationRow[], id: string | null): string {
  if (!id) return ''
  return locationCode(locations.find(l => l.id === id))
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
