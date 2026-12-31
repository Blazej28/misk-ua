'use client'

import { COMPANY_REGISTRY_LOOKUP } from '@/lib/country/ua/ids'

import { useState } from 'react'
import { Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  MAX_THIRD_PARTIES,
  THIRD_PARTY_ID_TYPES,
  THIRD_PARTY_ROLES,
  emptyThirdParty,
  type ThirdParty,
} from '@/lib/invoicing/third-parties'
import { api } from './api'

/** Sekcja „Podmiot trzeci” w formularzu faktury (FA(3) Podmiot3). */
export function ThirdPartiesEditor({ value, onChange }: { value: ThirdParty[]; onChange: (v: ThirdParty[]) => void }) {
  const [loading, setLoading] = useState<number | null>(null)
  const update = (i: number, patch: Partial<ThirdParty>) =>
    onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i))

  const lookup = async (i: number) => {
    const nip = (value[i].nip ?? '').replace(/[^0-9]/g, '').slice(0, 10)
    if (nip.length !== 10) return toast.error('Wpisz 10 cyfr NIP')
    setLoading(i)
    try {
      const d = await api<{ name?: string; street?: string; city?: string; postalCode?: string }>(
        `/api/company-by-nip?nip=${nip}`,
      )
      update(i, {
        name: d.name || value[i].name,
        address: d.street || value[i].address,
        city: d.city || value[i].city,
        postal_code: d.postalCode || value[i].postal_code,
      })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  return (
    <details className="rounded-md border px-3 py-2 sm:col-span-2" open={value.length > 0}>
      <summary className="cursor-pointer text-sm font-medium">
        Podmiot trzeci (odbiorca, JST, grupa VAT){value.length ? ` – ${value.length}` : ''}
      </summary>
      <p className="mt-1 text-xs text-muted-foreground">
        Opcjonalnie. Np. oddział lub szkoła jako odbiorca, gdy nabywcą jest firma albo gmina. Trafia do KSeF (Podmiot3)
        i na wydruk. Podmiot z NIP zobaczy fakturę także u siebie w KSeF.
      </p>
      {value.map((p, i) => (
        <div key={i} className="mt-3 grid gap-3 rounded-md bg-muted/40 p-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex items-center justify-between">
              <Label>Rola</Label>
              <Button type="button" variant="ghost" size="sm" onClick={() => remove(i)}>
                <Trash2 className="mr-1 h-4 w-4" /> Usuń
              </Button>
            </div>
            <Select value={p.role} onValueChange={v => update(i, { role: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THIRD_PARTY_ROLES.map(r => (
                  <SelectItem key={r.code} value={r.code}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(p.role === '8' || p.role === '10') && (
              <p className="text-xs text-muted-foreground">
                W KSeF nabywca zostanie oznaczony jako {p.role === '8' ? 'JST' : 'grupa VAT'}, a ten podmiot jako
                odbiorca.
              </p>
            )}
          </div>
          {p.role === 'other' && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Opis roli</Label>
              <Input
                aria-label="Opis roli"
                value={p.role_other ?? ''}
                maxLength={256}
                onChange={e => update(i, { role_other: e.target.value })}
              />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Identyfikator</Label>
            <Select value={p.id_type} onValueChange={v => update(i, { id_type: v as ThirdParty['id_type'] })}>
              <SelectTrigger aria-label="Identyfikator">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THIRD_PARTY_ID_TYPES.map(r => (
                  <SelectItem key={r.code} value={r.code}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(p.id_type === 'NIP' || p.id_type === 'IDWEW') && (
            <div className="space-y-1.5">
              <Label>{p.id_type === 'NIP' ? 'Код ЄДРПОУ, РНОКПП або ІПН' : 'Identyfikator wewnętrzny'}</Label>
              <div className="flex gap-2">
                <Input
                  aria-label={p.id_type === 'NIP' ? 'NIP' : 'Identyfikator wewnętrzny'}
                  value={p.nip ?? ''}
                  placeholder={p.id_type === 'IDWEW' ? '1234567890-00001' : ''}
                  onChange={e => update(i, { nip: e.target.value })}
                />
                {COMPANY_REGISTRY_LOOKUP && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    title="Pobierz dane z rejestru"
                    onClick={() => lookup(i)}
                  >
                    {loading === i ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  </Button>
                )}
              </div>
            </div>
          )}
          {(p.id_type === 'UE' || p.id_type === 'OTHER') && (
            <div className="grid grid-cols-[5rem_1fr] gap-2">
              <div className="space-y-1.5">
                <Label>Kraj</Label>
                <Input
                  aria-label="Kraj"
                  value={p.eu_code ?? ''}
                  maxLength={2}
                  onChange={e => update(i, { eu_code: e.target.value.toUpperCase() })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{p.id_type === 'UE' ? 'Numer VAT UE' : 'Identyfikator'}</Label>
                <Input
                  aria-label={p.id_type === 'UE' ? 'Numer VAT UE' : 'Identyfikator'}
                  value={p.tax_id ?? ''}
                  onChange={e => update(i, { tax_id: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Nazwa</Label>
            <Input
              aria-label="Nazwa"
              value={p.name ?? ''}
              maxLength={512}
              onChange={e => update(i, { name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Adres</Label>
            <Input
              aria-label="Adres"
              value={p.address ?? ''}
              placeholder="ulica i numer"
              onChange={e => update(i, { address: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-[7rem_1fr_4rem] gap-2 sm:col-span-2">
            <Input
              value={p.postal_code ?? ''}
              placeholder="kod"
              onChange={e => update(i, { postal_code: e.target.value })}
            />
            <Input value={p.city ?? ''} placeholder="miejscowość" onChange={e => update(i, { city: e.target.value })} />
            <Input
              value={p.country ?? 'UA'}
              maxLength={2}
              onChange={e => update(i, { country: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>E-mail</Label>
            <Input
              aria-label="E-mail"
              type="email"
              value={p.email ?? ''}
              onChange={e => update(i, { email: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Numer klienta</Label>
            <Input
              aria-label="Numer klienta"
              value={p.client_number ?? ''}
              onChange={e => update(i, { client_number: e.target.value })}
            />
          </div>
          {p.role === '4' && (
            <div className="space-y-1.5">
              <Label>Udział nabywcy (%)</Label>
              <Input
                aria-label="Udział nabywcy (%)"
                inputMode="decimal"
                value={p.share ?? ''}
                onChange={e => update(i, { share: e.target.value })}
              />
            </div>
          )}
        </div>
      ))}
      {value.length < MAX_THIRD_PARTIES && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => onChange([...value, emptyThirdParty()])}
        >
          <Plus className="mr-1 h-4 w-4" /> Dodaj podmiot trzeci
        </Button>
      )}
    </details>
  )
}
