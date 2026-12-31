'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Repeat } from 'lucide-react'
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
import { api } from './api'
import { UsagePicker } from '@/components/billing/usage-picker'
import { useApp } from '@/lib/context'

const addMonth = (iso: string) => {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString().slice(0, 10)
}

/** Przycisk „Cyklicznie” na fakturze: tworzy harmonogram powielania tej faktury. */
export function RecurringButton({
  invoiceId,
  issueDate,
  dueDate,
  buyerNip,
}: {
  invoiceId: string
  issueDate: string
  dueDate: string | null
  buyerNip?: string | null
}) {
  const router = useRouter()
  const { userCompanies, activeCompany } = useApp()
  // Nabywca jest firmą w aplikacji (np. klient VTask)? Od razu podpowiadamy doliczanie jej zużycia.
  const buyerCompany = buyerNip
    ? userCompanies.find(c => c.nip && c.nip.replace(/\D/g, '') === buyerNip.replace(/\D/g, ''))
    : undefined
  const [usage, setUsage] = useState<{ companyId: string | null; items: string[] }>({
    companyId: buyerCompany && buyerCompany.id !== activeCompany?.id ? buyerCompany.id : null,
    items:
      buyerCompany && buyerCompany.id !== activeCompany?.id
        ? ['sales_invoices', 'cost_invoices', 'whatsapp_in', 'whatsapp_out', 'ai_tokens']
        : [],
  })
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const paymentDays = dueDate ? Math.max(0, Math.round((Date.parse(dueDate) - Date.parse(issueDate)) / 86_400_000)) : 14
  const [f, setF] = useState({
    name: '',
    frequency: 'monthly',
    interval_count: 1,
    next_run: addMonth(issueDate),
    end_date: '',
    max_count: '',
    sale_date_mode: 'issue',
    payment_days: paymentDays,
    auto_issue: true,
    auto_ksef: false,
    auto_email: false,
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(p => ({ ...p, [k]: v }))

  const save = async () => {
    setSaving(true)
    try {
      await api('/api/invoicing/recurring', {
        method: 'POST',
        body: JSON.stringify({
          ...f,
          invoice_id: invoiceId,
          usage_company_id: usage.companyId,
          usage_items: usage.items,
        }),
      })
      toast.success('Ustawiono fakturę cykliczną')
      setOpen(false)
      router.push('/invoices/recurring')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Repeat className="mr-2 h-4 w-4" /> Cyklicznie
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Faktura cykliczna</DialogTitle>
            <DialogDescription>
              Ta faktura będzie wzorem. W dniu terminu powstanie nowa z tymi samymi pozycjami i nabywcą oraz kolejnym
              numerem.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Nazwa (opcjonalnie)</Label>
              <Input
                aria-label="Nazwa (opcjonalnie)"
                value={f.name}
                placeholder="np. Abonament serwisowy"
                onChange={e => set('name', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Powtarzaj</Label>
              <Select value={f.frequency} onValueChange={v => set('frequency', v)}>
                <SelectTrigger aria-label="Powtarzaj">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">co tydzień</SelectItem>
                  <SelectItem value="monthly">co miesiąc</SelectItem>
                  <SelectItem value="quarterly">co kwartał</SelectItem>
                  <SelectItem value="yearly">co rok</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Pierwsza faktura</Label>
              <Input
                aria-label="Pierwsza faktura"
                type="date"
                value={f.next_run}
                onChange={e => set('next_run', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Data sprzedaży</Label>
              <Select value={f.sale_date_mode} onValueChange={v => set('sale_date_mode', v)}>
                <SelectTrigger aria-label="Data sprzedaży">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="issue">jak data wystawienia</SelectItem>
                  <SelectItem value="prev_month_end">ostatni dzień poprzedniego miesiąca</SelectItem>
                  <SelectItem value="month_end">ostatni dzień miesiąca</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Termin płatności (dni)</Label>
              <Input
                aria-label="Termin płatności (dni)"
                type="number"
                min={0}
                value={f.payment_days}
                onChange={e => set('payment_days', Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Zakończ po dacie (opcjonalnie)</Label>
              <Input
                aria-label="Zakończ po dacie (opcjonalnie)"
                type="date"
                value={f.end_date}
                onChange={e => set('end_date', e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Albo po liczbie faktur</Label>
              <Input
                aria-label="Albo po liczbie faktur"
                inputMode="numeric"
                value={f.max_count}
                onChange={e => set('max_count', e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={f.auto_issue} onCheckedChange={v => set('auto_issue', v)} />
              Od razu wystawiaj (nadaj numer). Wyłączone: powstaje szkic do sprawdzenia
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={f.auto_ksef} disabled={!f.auto_issue} onCheckedChange={v => set('auto_ksef', v)} />
              Wysyłaj automatycznie do KSeF
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={f.auto_email} disabled={!f.auto_issue} onCheckedChange={v => set('auto_email', v)} />
              Wysyłaj e-mailem do nabywcy
            </label>
            <div className="sm:col-span-2">
              <UsagePicker
                companyId={usage.companyId}
                items={usage.items}
                onChange={setUsage}
                excludeCompanyId={activeCompany?.id}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz harmonogram
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
