'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, Pencil, Plus, Repeat, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { api } from './api'
import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'

/**
 * Cykliczna faktura za usługi biura dla firmy-klienta (kafelek w „Moi klienci”, tryb księgowej).
 * Wystawcą jest wybrana firma biura, nabywcą ta firma-klient; dane nabywcy pobierane są z karty firmy
 * w dniu wystawienia, więc zmiana adresu klienta nie wymaga poprawiania harmonogramu.
 */

interface Item {
  name: string
  quantity: string
  unit: string
  unit_price: string
  vat_rate: string
}
interface Schedule {
  id: string
  company_id: string
  name: string
  frequency: 'monthly' | 'quarterly' | 'yearly' | 'weekly'
  next_run: string
  payment_days: number
  sale_date_mode: 'issue' | 'prev_month_end' | 'month_end'
  auto_issue: boolean
  auto_ksef: boolean
  auto_email: boolean
  active: boolean
  generated_count: number
  last_error: string | null
  buyer_email: string | null
  service_exemption_basis: string | null
  service_items: { name: string; quantity: number; unit: string; unit_price: number; vat_rate: string }[]
  seller: { id: string; name: string } | null
  last_invoice: { id: string; number: string | null; status: string } | null
}

const SELLER_KEY = 'sk-service-fee-seller'
const VAT_OPTIONS = [
  { code: '20', label: '20%' },
  { code: '14', label: '14%' },
  { code: '7', label: '7%' },
  { code: 'zw', label: 'звільнено від ПДВ' },
  { code: 'bez', label: 'без ПДВ' },
]
const FREQ: Record<string, string> = { monthly: 'co miesiąc', quarterly: 'co kwartał', yearly: 'co rok', weekly: 'co tydzień' }

/** Pierwszy dzień następnego miesiąca: faktura za poprzedni miesiąc. */
function firstOfNextMonth() {
  const d = new Date()
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1, 12)).toISOString().slice(0, 10)
}
const emptyItem = (): Item => ({ name: 'Usługi księgowe za {okres}', quantity: '1', unit: 'usł.', unit_price: '', vat_rate: DEFAULT_VAT })
const netOf = (items: { quantity: number | string; unit_price: number | string }[]) =>
  items.reduce((a, i) => a + Number(String(i.quantity).replace(',', '.')) * Number(String(i.unit_price).replace(',', '.') || 0), 0)
const zl = (n: number) => `${n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

function readSeller(): string | null {
  try {
    return localStorage.getItem(SELLER_KEY)
  } catch {
    return null
  }
}
function writeSeller(id: string) {
  try {
    localStorage.setItem(SELLER_KEY, id)
  } catch {}
}

export function ServiceFeeDialog({
  client,
  open,
  onOpenChange,
}: {
  client: { id: string; name: string; nip: string | null }
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { userCompanies } = useApp()
  const sellers = useMemo(() => userCompanies.filter(c => c.id !== client.id), [userCompanies, client.id])
  const [schedules, setSchedules] = useState<Schedule[] | null>(null)
  const [editing, setEditing] = useState<Schedule | 'new' | null>(null)
  const [saving, setSaving] = useState(false)

  const blank = useCallback(() => {
    const remembered = readSeller()
    return {
      seller_company_id: sellers.find(s => s.id === remembered)?.id ?? sellers[0]?.id ?? '',
      items: [emptyItem()],
      frequency: 'monthly',
      next_run: firstOfNextMonth(),
      sale_date_mode: 'prev_month_end',
      payment_days: '14',
      buyer_email: '',
      exemption_basis: '',
      auto_issue: true,
      auto_ksef: false,
      auto_email: false,
    }
  }, [sellers])
  const [f, setF] = useState(blank)
  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) => setF(p => ({ ...p, [k]: v }))
  const setItem = (i: number, patch: Partial<Item>) => setF(p => ({ ...p, items: p.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }))

  const load = useCallback(async () => {
    try {
      const r = await api<{ schedules: Schedule[] }>(`/api/invoicing/recurring/service?client_company_id=${encodeURIComponent(client.id)}`)
      setSchedules(r.schedules)
      if (r.schedules.length === 0) {
        setF(blank())
        setEditing('new')
      }
    } catch (e) {
      toast.error((e as Error).message)
      setSchedules([])
    }
  }, [client.id, blank])

  useEffect(() => {
    if (open) {
      setSchedules(null)
      setEditing(null)
      load()
    }
  }, [open, load])

  const startEdit = (s: Schedule) => {
    setF({
      seller_company_id: s.company_id,
      items: s.service_items.map(i => ({
        name: i.name,
        quantity: String(i.quantity),
        unit: i.unit,
        unit_price: String(i.unit_price).replace('.', ','),
        vat_rate: i.vat_rate,
      })),
      frequency: s.frequency,
      next_run: s.next_run,
      sale_date_mode: s.sale_date_mode,
      payment_days: String(s.payment_days),
      buyer_email: s.buyer_email ?? '',
      exemption_basis: s.service_exemption_basis ?? '',
      auto_issue: s.auto_issue,
      auto_ksef: s.auto_ksef,
      auto_email: s.auto_email,
    })
    setEditing(s)
  }

  const save = async () => {
    setSaving(true)
    try {
      const body = {
        ...f,
        payment_days: Number(f.payment_days) || 0,
        items: f.items.map(i => ({ ...i, unit_price: i.unit_price.replace(',', '.'), quantity: i.quantity.replace(',', '.') })),
      }
      if (editing === 'new') {
        await api('/api/invoicing/recurring/service', {
          method: 'POST',
          body: JSON.stringify({ ...body, client_company_id: client.id }),
        })
        writeSeller(f.seller_company_id)
        toast.success('Ustawiono cykliczną fakturę za usługi')
      } else if (editing) {
        const { seller_company_id: _s, ...rest } = body
        await api('/api/invoicing/recurring/service', { method: 'PUT', body: JSON.stringify({ ...rest, id: editing.id }) })
        toast.success('Zapisano zmiany')
      }
      setEditing(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const toggle = async (s: Schedule, active: boolean) => {
    try {
      await api(`/api/invoicing/recurring/${s.id}`, { method: 'PUT', body: JSON.stringify({ active }) })
      setSchedules(prev => prev?.map(x => (x.id === s.id ? { ...x, active } : x)) ?? prev)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (s: Schedule) => {
    if (!window.confirm('Usunąć tę fakturę cykliczną? Wystawione już faktury zostaną.')) return
    try {
      await api(`/api/invoicing/recurring/${s.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const hasZw = f.items.some(i => i.vat_rate === 'zw')
  const net = netOf(f.items)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Repeat className="h-5 w-5" /> Faktura cykliczna za usługi
          </DialogTitle>
          <DialogDescription>
            Nabywca: <span className="font-medium text-foreground">{client.name}</span>
            {client.nip ? ` · NIP ${client.nip}` : ''}. Dane nabywcy są brane z karty firmy w dniu wystawienia.
          </DialogDescription>
        </DialogHeader>

        {schedules === null ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : editing ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Wystawca (firma biura)</Label>
              {editing === 'new' ? (
                <Select value={f.seller_company_id} onValueChange={v => set('seller_company_id', v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Wybierz firmę biura" />
                  </SelectTrigger>
                  <SelectContent>
                    {sellers.map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name} {s.nip ? `· NIP ${s.nip}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-sm font-medium">{editing.seller?.name ?? '—'}</p>
              )}
              {editing === 'new' && sellers.length === 0 && (
                <p className="text-xs text-destructive">Dodaj najpierw firmę biura w „Moi klienci”, żeby mogła wystawiać faktury.</p>
              )}
            </div>

            <div className="space-y-2">
              <Label>Pozycje</Label>
              {f.items.map((it, i) => (
                <div key={i} className="grid grid-cols-12 gap-2">
                  <Input
                    className="col-span-12 sm:col-span-6"
                    value={it.name}
                    onChange={e => setItem(i, { name: e.target.value })}
                    placeholder="Nazwa usługi"
                    aria-label="Nazwa usługi"
                  />
                  <Input
                    className="col-span-3 sm:col-span-1 px-2"
                    value={it.quantity}
                    onChange={e => setItem(i, { quantity: e.target.value })}
                    inputMode="decimal"
                    aria-label="Ilość"
                  />
                  <Input
                    className="col-span-4 sm:col-span-2"
                    value={it.unit_price}
                    onChange={e => setItem(i, { unit_price: e.target.value })}
                    inputMode="decimal"
                    placeholder="Netto"
                    aria-label="Cena netto"
                  />
                  <Select value={it.vat_rate} onValueChange={v => setItem(i, { vat_rate: v })}>
                    <SelectTrigger className="col-span-4 sm:col-span-2" aria-label="Stawka VAT">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VAT_OPTIONS.map(o => (
                        <SelectItem key={o.code} value={o.code}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="col-span-1"
                    disabled={f.items.length === 1}
                    onClick={() => set('items', f.items.filter((_, j) => j !== i))}
                    aria-label="Usuń pozycję"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <Button variant="outline" size="sm" onClick={() => set('items', [...f.items, { ...emptyItem(), name: '' }])}>
                  <Plus className="mr-1 h-4 w-4" /> Pozycja
                </Button>
                <span className="text-sm text-muted-foreground">Razem netto: {zl(net)}</span>
              </div>
              <p className="text-xs text-muted-foreground">„{'{okres}'}” w nazwie zamieni się na miesiąc sprzedaży, np. „październik 2026”.</p>
            </div>

            {hasZw && (
              <div className="space-y-2">
                <Label>Podstawa zwolnienia z VAT</Label>
                <Input value={f.exemption_basis} onChange={e => set('exemption_basis', e.target.value)} placeholder="art. 113 ust. 1 ustawy o VAT" />
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Częstotliwość</Label>
                <Select value={f.frequency} onValueChange={v => set('frequency', v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">co miesiąc</SelectItem>
                    <SelectItem value="quarterly">co kwartał</SelectItem>
                    <SelectItem value="yearly">co rok</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Pierwsza faktura</Label>
                <Input type="date" value={f.next_run} onChange={e => set('next_run', e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Data sprzedaży</Label>
                <Select value={f.sale_date_mode} onValueChange={v => set('sale_date_mode', v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="prev_month_end">ostatni dzień poprzedniego miesiąca</SelectItem>
                    <SelectItem value="month_end">ostatni dzień bieżącego miesiąca</SelectItem>
                    <SelectItem value="issue">dzień wystawienia</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Termin płatności (dni)</Label>
                <Input value={f.payment_days} onChange={e => set('payment_days', e.target.value)} inputMode="numeric" />
              </div>
            </div>

            <div className="space-y-2">
              <Label>E-mail klienta do wysyłki faktury</Label>
              <Input value={f.buyer_email} onChange={e => set('buyer_email', e.target.value)} placeholder="np. biuro@klient.pl" type="email" />
            </div>

            <div className="space-y-3 rounded-lg border p-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                Wystawiaj od razu (bez tego zostaje szkic do sprawdzenia)
                <Switch checked={f.auto_issue} onCheckedChange={v => set('auto_issue', v)} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                Wysyłaj do KSeF
                <Switch checked={f.auto_ksef} disabled={!f.auto_issue} onCheckedChange={v => set('auto_ksef', v)} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                Wysyłaj klientowi e-mailem
                <Switch checked={f.auto_email} disabled={!f.auto_issue || !f.buyer_email} onCheckedChange={v => set('auto_email', v)} />
              </label>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {schedules.map(s => (
              <div key={s.id} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {zl(netOf(s.service_items))} netto · {FREQ[s.frequency]}
                    </p>
                    <p className="text-xs text-muted-foreground">Wystawca: {s.seller?.name ?? '—'}</p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{s.service_items.map(i => i.name).join(', ')}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Badge variant={s.active ? 'secondary' : 'outline'}>{s.active ? `następna ${s.next_run}` : 'wstrzymana'}</Badge>
                      {!s.auto_issue && <Badge variant="outline">szkic</Badge>}
                      {s.auto_ksef && <Badge variant="secondary">KSeF</Badge>}
                      {s.auto_email && <Badge variant="secondary">e-mail</Badge>}
                      {s.generated_count > 0 && <Badge variant="outline">wystawiono {s.generated_count}</Badge>}
                    </div>
                    {s.last_error && <p className="mt-1 text-xs text-destructive">{s.last_error}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Switch checked={s.active} onCheckedChange={v => toggle(s, v)} aria-label="Aktywna" />
                    <Button variant="ghost" size="icon" onClick={() => startEdit(s)} aria-label="Edytuj">
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => remove(s)} aria-label="Usuń">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setF(blank())
                setEditing('new')
              }}
            >
              <Plus className="mr-2 h-4 w-4" /> Dodaj kolejną
            </Button>
            <p className="text-xs text-muted-foreground">
              Wystawione faktury znajdziesz w Fakturach firmy biura, a harmonogramy w{' '}
              <Link href="/invoices/recurring" className="text-primary hover:underline">
                Fakturach cyklicznych
              </Link>
              .
            </p>
          </div>
        )}

        {editing && schedules !== null && (
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => (editing !== 'new' || schedules.length > 0 ? setEditing(null) : onOpenChange(false))}
            >
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving || !f.seller_company_id || net <= 0}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing === 'new' ? 'Ustaw fakturę cykliczną' : 'Zapisz'}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
