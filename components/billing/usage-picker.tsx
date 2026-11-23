'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'

export const USAGE_OPTIONS = [
  { key: 'sales_invoices', label: 'Faktury sprzedaży' },
  { key: 'cost_invoices', label: 'Faktury kosztowe' },
  { key: 'whatsapp_in', label: 'Wiadomości WhatsApp odebrane' },
  { key: 'whatsapp_out', label: 'Wiadomości WhatsApp wysłane' },
  { key: 'ai_tokens', label: 'Tokeny AI' },
] as const

const NONE = '__none__'

/** Wybór firmy-klienta, której zużycie doliczamy, i rodzajów zużycia. */
export function UsagePicker({
  companyId,
  items,
  onChange,
  excludeCompanyId,
}: {
  companyId: string | null
  items: string[]
  onChange: (v: { companyId: string | null; items: string[] }) => void
  excludeCompanyId?: string
}) {
  const { userCompanies } = useApp()
  const companies = [...userCompanies].filter(c => c.id !== excludeCompanyId).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="space-y-1.5">
        <Label>Dolicz zużycie firmy (za poprzedni miesiąc)</Label>
        <Select
          value={companyId ?? NONE}
          onValueChange={v =>
            onChange({ companyId: v === NONE ? null : v, items: v === NONE ? [] : items.length ? items : USAGE_OPTIONS.map(o => o.key) })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Nie doliczaj (tylko pozycje z wzoru)</SelectItem>
            {companies.map(c => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
                {c.nip ? ` · NIP ${c.nip}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {companyId && (
        <div className="grid gap-2 sm:grid-cols-2">
          {USAGE_OPTIONS.map(o => (
            <label key={o.key} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={items.includes(o.key)}
                onCheckedChange={c =>
                  onChange({ companyId, items: c ? [...items, o.key] : items.filter(x => x !== o.key) })
                }
              />
              {o.label}
            </label>
          ))}
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Ilości liczymy z aplikacji, ceny bierzemy z cennika w Fakturach cyklicznych. Pozycje z ceną 0 albo bez zużycia są pomijane.
          </p>
        </div>
      )}
    </div>
  )
}
