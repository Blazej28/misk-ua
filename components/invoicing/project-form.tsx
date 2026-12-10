'use client'

import { useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { useModuleEnabled } from '@/lib/use-company-access'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'

export interface ProjectFormValues {
  name: string
  buyer_name: string
  buyer_nip: string
  contract_number: string
  start_date: string
  end_date: string
  retention_percent: string
  reminder_years: string
  reminder_months: string
  status: 'active' | 'finished' | 'settled'
  notes: string
  /** Projekt prywatny, poza księgami firmy (wydatki bez faktur) */
  off_books: boolean
  /** Adres realizacji (budowy) – mapa na karcie projektu */
  site_address: string
}

export const emptyProject: ProjectFormValues = {
  name: '',
  buyer_name: '',
  buyer_nip: '',
  contract_number: '',
  start_date: '',
  end_date: '',
  retention_percent: '',
  reminder_years: '5',
  reminder_months: '0',
  status: 'active',
  notes: '',
  off_books: false,
  site_address: '',
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function projectToForm(p: any): ProjectFormValues {
  return {
    name: p.name ?? '',
    buyer_name: p.buyer_name ?? '',
    buyer_nip: p.buyer_nip ?? '',
    contract_number: p.contract_number ?? '',
    start_date: p.start_date ?? '',
    end_date: p.end_date ?? '',
    retention_percent: p.retention_percent != null ? String(p.retention_percent) : '',
    reminder_years: String(p.reminder_years ?? 0),
    reminder_months: String(p.reminder_months ?? 0),
    status: p.status ?? 'active',
    notes: p.notes ?? '',
    off_books: !!p.off_books,
    site_address: p.site_address ?? '',
  }
}

/** Ta sama reguła co na serwerze (lib/invoicing/payments.ts addYearsMonths), do podglądu w formularzu. */
function previewDue(end: string, years: string, months: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return null
  const y = Math.max(0, Math.floor(Number(years) || 0))
  const m = Math.max(0, Math.floor(Number(months) || 0))
  if (!y && !m) return null
  const [yy, mm, dd] = end.split('-').map(Number)
  const total = mm - 1 + y * 12 + m
  const ny = yy + Math.floor(total / 12)
  const nm = total % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`
}

export function ProjectForm({
  initial,
  onSubmit,
  onCancel,
  submitLabel = 'Zapisz',
  companyId,
}: {
  initial: ProjectFormValues
  onSubmit: (v: ProjectFormValues) => Promise<void>
  onCancel?: () => void
  submitLabel?: string
  /** Firma projektu (do sprawdzenia, czy moduł kaucji jest włączony); domyślnie wybrana firma. */
  companyId?: string | null
}) {
  const { activeCompany } = useApp()
  // Moduł kaucji wyłączony: pola kaucji znikają, ale ich wartości zostają w formularzu i zapisują się bez zmian.
  const retentionOn = useModuleEnabled(companyId ?? activeCompany?.id, 'retention')
  const [v, setV] = useState(initial)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof ProjectFormValues) => (e: { target: { value: string } }) => setV(prev => ({ ...prev, [k]: e.target.value }))
  const due = useMemo(() => previewDue(v.end_date, v.reminder_years, v.reminder_months), [v.end_date, v.reminder_years, v.reminder_months])

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async e => {
        e.preventDefault()
        setBusy(true)
        try {
          await onSubmit(v)
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="space-y-1 sm:col-span-2">
        <Label>Nazwa projektu</Label>
        <Input required value={v.name} onChange={set('name')} placeholder="np. Budynek biurowy ul. Leśna 5" />
      </div>
      <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm sm:col-span-2">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4"
          checked={v.off_books}
          onChange={e => setV(prev => ({ ...prev, off_books: e.target.checked }))}
        />
        <span>
          <span className="font-medium">Projekt prywatny – poza księgami</span>
          <span className="block text-xs text-muted-foreground">
            Np. remont własnego domu. Wydatki wpisujesz ręcznie, bez faktur; nic nie trafia do KPiR, VAT ani kosztów firmy.
          </span>
        </span>
      </label>
      {!v.off_books && <>
      <div className="space-y-1">
        <Label>Zamawiający</Label>
        <Input value={v.buyer_name} onChange={set('buyer_name')} />
      </div>
      <div className="space-y-1">
        <Label>NIP zamawiającego</Label>
        <Input value={v.buyer_nip} onChange={set('buyer_nip')} />
      </div>
      <div className="space-y-1">
        <Label>Numer umowy</Label>
        <Input value={v.contract_number} onChange={set('contract_number')} />
      </div>
      {retentionOn && (
        <div className="space-y-1">
          <Label>Kaucja gwarancyjna (% brutto)</Label>
          <Input inputMode="decimal" value={v.retention_percent} onChange={set('retention_percent')} placeholder="np. 5" />
        </div>
      )}
      </>}
      <div className="space-y-1 sm:col-span-2">
        <Label>{BUDGET_T.siteAddress}</Label>
        <Input value={v.site_address} onChange={set('site_address')} placeholder={BUDGET_T.siteAddressPh} />
      </div>
      <div className="space-y-1">
        <Label>Data rozpoczęcia</Label>
        <Input type="date" value={v.start_date} onChange={set('start_date')} />
      </div>
      <div className="space-y-1">
        <Label>Data zakończenia (odbioru)</Label>
        <Input type="date" value={v.end_date} onChange={set('end_date')} />
      </div>
      {retentionOn && !v.off_books && <div className="space-y-1 sm:col-span-2">
        <Label>Przypomnij o zwrocie kaucji po</Label>
        <div className="flex items-center gap-2">
          <Input className="w-20" type="number" min={0} value={v.reminder_years} onChange={set('reminder_years')} />
          <span className="text-sm text-muted-foreground">latach</span>
          <Input className="w-20" type="number" min={0} max={11} value={v.reminder_months} onChange={set('reminder_months')} />
          <span className="text-sm text-muted-foreground">miesiącach od zakończenia</span>
        </div>
        <p className="text-xs text-muted-foreground">
          {due
            ? `Termin zwrotu kaucji: ${due}. Przypomnienie przyjdzie 30 dni wcześniej.`
            : 'Ustaw datę zakończenia i okres, a aplikacja wyliczy termin zwrotu kaucji.'}
        </p>
      </div>}
      <div className="space-y-1">
        <Label>Status</Label>
        <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={v.status} onChange={set('status')}>
          <option value="active">w trakcie</option>
          <option value="finished">{retentionOn ? 'zakończony, kaucja do odebrania' : 'zakończony'}</option>
          <option value="settled">zakończony, rozliczony</option>
        </select>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label>Uwagi</Label>
        <Textarea rows={2} value={v.notes} onChange={set('notes')} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Anuluj
          </Button>
        )}
      </div>
    </form>
  )
}
