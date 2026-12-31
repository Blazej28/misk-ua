'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { OBLIGATION_TYPES, type Template } from '@/lib/office/core'

export interface StaffMember {
  id: string
  name: string
  roles: string[]
}
export interface OfficeSettings {
  accountant_user_id: string | null
  hr_user_id: string | null
  tax_reminder_days: number | null
  documents_reminder_day: number | null
}

interface Row {
  tax_type: string
  active: boolean
  cycle: 'monthly' | 'quarterly'
  due_day: string
  account_number: string
  default_amount: string
}

const NONE = '__none__'

/**
 * Ustawienia klienta w panelu biura: opiekunowie, przypomnienia (po terminie zapłaty, o dokumentach)
 * i – gdy podano templates – pozycje składek i podatków (cykl, dzień terminu, rachunek, stała kwota).
 */
export function ClientSettingsDialog(props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  company: { id: string; name: string }
  settings: OfficeSettings | null
  staff: StaffMember[]
  templates?: Template[]
  onSaved: () => void
}) {
  const { open, onOpenChange, company, settings, staff, templates, onSaved } = props
  const [acc, setAcc] = useState(NONE)
  const [hr, setHr] = useState(NONE)
  const [taxDays, setTaxDays] = useState('')
  const [docsDay, setDocsDay] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setAcc(settings?.accountant_user_id ?? NONE)
    setHr(settings?.hr_user_id ?? NONE)
    setTaxDays(settings?.tax_reminder_days ? String(settings.tax_reminder_days) : '')
    setDocsDay(settings?.documents_reminder_day ? String(settings.documents_reminder_day) : '')
    if (templates) {
      setRows(
        OBLIGATION_TYPES.map(t => {
          const x = templates.find(y => y.tax_type === t.type)
          return {
            tax_type: t.type,
            active: !!x?.active,
            cycle: x?.cycle ?? 'monthly',
            due_day: String(x?.due_day ?? t.day),
            account_number: x?.account_number ?? '',
            default_amount: x?.default_amount != null ? String(x.default_amount).replace('.', ',') : '',
          }
        }),
      )
    }
  }, [open, settings, templates])

  const set = (type: string, patch: Partial<Row>) =>
    setRows(rs => rs.map(r => (r.tax_type === type ? { ...r, ...patch } : r)))

  const save = async () => {
    setBusy(true)
    try {
      await api('/api/office/obligations', {
        method: 'POST',
        body: JSON.stringify({
          action: 'settings',
          company_ids: [company.id],
          patch: {
            accountant_user_id: acc === NONE ? null : acc,
            hr_user_id: hr === NONE ? null : hr,
            tax_reminder_days: taxDays.trim() === '' ? null : Number(taxDays),
            documents_reminder_day: docsDay.trim() === '' ? null : Number(docsDay),
          },
        }),
      })
      if (templates) {
        await api('/api/office/obligations', {
          method: 'POST',
          body: JSON.stringify({
            action: 'templates',
            company_id: company.id,
            templates: rows.filter(r => r.active).map(r => ({ ...r, due_day: Number(r.due_day) })),
          }),
        })
      }
      toast.success('Zapisano ustawienia klienta')
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const accountants = staff.filter(s => s.roles.some(r => r.startsWith('accountant')))
  const hrStaff = staff.filter(s => s.roles.includes('hr') || s.roles.some(r => r.startsWith('accountant')))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Ustawienia klienta: {company.name}</DialogTitle>
          <DialogDescription>
            Opiekunowie, przypomnienia dla klienta{templates ? ' i pozycje do zapłaty wysyłane co miesiąc' : ''}.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Opiekun księgowy</Label>
            <Select value={acc} onValueChange={setAcc}>
              <SelectTrigger aria-label="Opiekun księgowy">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Brak</SelectItem>
                {accountants.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Opiekun kadrowy</Label>
            <Select value={hr} onValueChange={setHr}>
              <SelectTrigger aria-label="Opiekun kadrowy">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Brak</SelectItem>
                {hrStaff.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Przypomnienie o zapłacie po (dniach po terminie)</Label>
            <Input
              aria-label="Przypomnienie o zapłacie po (dniach po terminie)"
              inputMode="numeric"
              placeholder="puste = wyłączone"
              value={taxDays}
              onChange={e => setTaxDays(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
            <p className="text-xs text-muted-foreground">
              Klient dostanie jedno przypomnienie (w aplikacji i e-mailem), jeśli nie zapłacił i nie kliknął
              „Zapłacone”.
            </p>
          </div>
          <div className="space-y-1">
            <Label>Dokumenty do dnia miesiąca</Label>
            <Input
              aria-label="Dokumenty do dnia miesiąca"
              inputMode="numeric"
              placeholder="puste = wyłączone"
              value={docsDay}
              onChange={e => setDocsDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
            <p className="text-xs text-muted-foreground">
              Co miesiąc, 3 dni przed tym dniem, klient dostanie prośbę o dokumenty za poprzedni miesiąc (chyba że
              potwierdził komplet).
            </p>
          </div>
        </div>

        {templates && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Pozycje do zapłaty (szablon)</p>
            <p className="text-xs text-muted-foreground">
              Włączone pozycje pojawiają się co miesiąc (kwartalne w marcu, czerwcu, wrześniu i grudniu) z terminem w
              następnym miesiącu. Stała kwota wpisze się sama (np. faktura za księgowość).
            </p>
            <div className="space-y-2">
              {rows.map(r => {
                const t = OBLIGATION_TYPES.find(x => x.type === r.tax_type)!
                return (
                  <div
                    key={r.tax_type}
                    className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[170px_120px_70px_1fr_110px]"
                  >
                    <label className="flex items-center gap-2 text-sm">
                      <Switch checked={r.active} onCheckedChange={v => set(r.tax_type, { active: v })} />
                      <span>
                        <span className="font-medium">{t.label}</span>
                        <span className="block text-xs text-muted-foreground">{t.hint}</span>
                      </span>
                    </label>
                    <div className="space-y-1">
                      <Label className="text-xs">Cykl</Label>
                      <Select
                        value={r.cycle}
                        onValueChange={v => set(r.tax_type, { cycle: v as Row['cycle'] })}
                        disabled={!r.active}
                      >
                        <SelectTrigger aria-label="Cykl" className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">Co miesiąc</SelectItem>
                          <SelectItem value="quarterly">Co kwartał</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Dzień</Label>
                      <Input
                        aria-label="Dzień"
                        className="h-8"
                        inputMode="numeric"
                        value={r.due_day}
                        disabled={!r.active}
                        onChange={e => set(r.tax_type, { due_day: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Rachunek</Label>
                      <Input
                        aria-label="Rachunek"
                        className="h-8"
                        placeholder={
                          t.account === 'zus'
                            ? 'rachunek składkowy'
                            : t.account === 'tax'
                              ? 'mikrorachunek podatkowy'
                              : 'rachunek biura'
                        }
                        value={r.account_number}
                        disabled={!r.active}
                        onChange={e => set(r.tax_type, { account_number: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Stała kwota</Label>
                      <Input
                        aria-label="Stała kwota"
                        className="h-8"
                        inputMode="decimal"
                        placeholder="opcjonalnie"
                        value={r.default_amount}
                        disabled={!r.active}
                        onChange={e => set(r.tax_type, { default_amount: e.target.value })}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
