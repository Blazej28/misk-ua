'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Car, Loader2, Lock, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { ParsedPolicyVehicle } from '@/lib/vehicles/policy-vehicle'

export interface VehicleBrief {
  id: string
  registration: string
  make: string | null
  model: string | null
  archived?: boolean
}

export interface PolicyVehicleLink {
  kind: 'matched' | 'ambiguous' | 'missing' | 'manual' | 'not_applicable'
  vehicle: VehicleBrief | null
  candidates: VehicleBrief[]
  parsed: ParsedPolicyVehicle | null
}

/** Polisa bez auta: zamiast „Nie dotyczy pojazdu” sam rodzaj polisy, np. „POLISA OC”. */
const POLICY_KIND: Record<string, string> = {
  oc_firm: 'POLISA OC',
  life: 'POLISA NA ŻYCIE',
  property: 'POLISA MAJĄTKOWA',
  health: 'POLISA ZDROWOTNA',
}

const name = (v: { make?: string | null; model?: string | null }) => [v.make, v.model].filter(Boolean).join(' ')
const label = (v: VehicleBrief) => `${v.registration}${name(v) ? ` · ${name(v)}` : ''}`

function VehicleLinkText({ vehicle }: { vehicle: VehicleBrief }) {
  return (
    <Link
      href={`/client/vehicles/${vehicle.id}`}
      className="inline-flex items-center gap-1.5 text-blue-600 hover:underline"
    >
      <Car className="h-4 w-4 shrink-0" />
      <span className="font-mono">{vehicle.registration}</span>
      {name(vehicle) && <span className="text-foreground">· {name(vehicle)}</span>}
      {vehicle.archived && <span className="text-xs text-muted-foreground">(archiwum)</span>}
    </Link>
  )
}

/**
 * Pole „Auto” na karcie polisy. Auto wynika z polisy (numer rejestracyjny / VIN), więc zwykle jest tylko do odczytu.
 * Wybór jest możliwy tylko przy polisie bez danych auta albo gdy polisa pasuje do kilku aut.
 */
export function PolicyVehicleField(props: {
  companyId: string
  policyId: string
  policyType?: string
  vehicleId: string | null
  link: PolicyVehicleLink | undefined
  vehicles: VehicleBrief[]
  onChanged: () => void
}) {
  const { link } = props
  const [busy, setBusy] = useState(false)
  if (!link) return null

  const setVehicle = async (vehicleId: string | null) => {
    setBusy(true)
    try {
      const r = await fetch('/api/insurance-policies', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: props.policyId, vehicle_id: vehicleId }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return toast.error(d.error || 'Nie zapisano auta')
      toast.success(vehicleId ? 'Polisa przypisana do auta' : 'Odpięto auto')
      props.onChanged()
    } finally {
      setBusy(false)
    }
  }

  const addFromPolicy = async () => {
    const p = link.parsed
    if (!p?.registration) return toast.error('Na polisie nie ma numeru rejestracyjnego — dodaj auto w Pojazdach')
    setBusy(true)
    try {
      const r = await fetch('/api/vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: props.companyId,
          registration: p.registration,
          vin: p.vin,
          make: p.make,
          model: p.model,
          production_year: p.production_year,
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return toast.error(d.error || 'Nie dodano auta')
      toast.success(`Dodano auto ${d.vehicle?.registration ?? p.registration} i przypisano polisę`)
      props.onChanged()
    } finally {
      setBusy(false)
    }
  }

  const row = (children: React.ReactNode) => (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium">Auto:</span>
      {children}
    </div>
  )

  switch (link.kind) {
    case 'matched':
      return row(
        <>
          {link.vehicle && <VehicleLinkText vehicle={link.vehicle} />}
          <span
            className="inline-flex items-center gap-1 text-xs text-muted-foreground"
            title="Numer rejestracyjny i VIN wynikają z polisy, więc auta nie można zmienić"
          >
            <Lock className="h-3 w-3" /> z polisy
          </span>
        </>,
      )

    case 'missing': {
      const p = link.parsed
      return (
        <div className="space-y-1.5">
          {row(
            <span>
              <span className="font-mono">{p?.registration ?? p?.vin}</span>
              {p && name(p) && <span> · {name(p)}</span>}
              <span className="text-muted-foreground"> — nie ma go w Pojazdach</span>
            </span>,
          )}
          {p?.registration && (
            <Button size="sm" variant="outline" onClick={addFromPolicy} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Plus className="h-4 w-4 mr-1.5" />}
              Dodaj pojazd z polisy
            </Button>
          )}
        </div>
      )
    }

    case 'ambiguous':
      return (
        <div className="space-y-1">
          {row(
            <Select value={props.vehicleId ?? undefined} onValueChange={v => setVehicle(v)} disabled={busy}>
              <SelectTrigger className="h-8 w-56 bg-background">
                <SelectValue placeholder="Wybierz auto" />
              </SelectTrigger>
              <SelectContent>
                {link.candidates.map(v => (
                  <SelectItem key={v.id} value={v.id}>
                    {label(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>,
          )}
          <p className="text-xs text-muted-foreground">Polisa pasuje do kilku aut w Pojazdach — wybierz właściwe.</p>
        </div>
      )

    case 'manual':
      if (!props.vehicles.length && !link.vehicle)
        return row(<span className="text-muted-foreground">Polisa nie podaje auta</span>)
      return row(
        <Select
          value={props.vehicleId ?? 'none'}
          onValueChange={v => setVehicle(v === 'none' ? null : v)}
          disabled={busy}
        >
          <SelectTrigger className="h-8 w-56 bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Bez auta</SelectItem>
            {link.vehicle && !props.vehicles.some(v => v.id === link.vehicle!.id) && (
              <SelectItem value={link.vehicle.id}>{label(link.vehicle)}</SelectItem>
            )}
            {props.vehicles.map(v => (
              <SelectItem key={v.id} value={v.id}>
                {label(v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>,
      )

    case 'not_applicable':
      return <p className="font-semibold tracking-wide">{POLICY_KIND[props.policyType ?? ''] ?? 'POLISA'}</p>
  }
}
