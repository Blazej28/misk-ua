'use client'

import { APP_LOCALE, DEFAULT_VAT_RATE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Eye, Loader2, Pencil, Plus, Repeat, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { api } from './api'
import type { PendingTime } from '@/lib/office/time-approvals-core'
import { formatMinutes } from '@/lib/office/time-core'
import { PeriodConflict, type PeriodConflictInfo } from './period-conflict'
import {
  SERVICE_SOURCES,
  SOURCE_BY_KEY,
  billingMonths,
  includedFor,
  isVariable,
  overlappingSources,
  type ServiceSource,
} from '@/lib/invoicing/service-sources'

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
  source: ServiceSource
  included: string
}
interface SavedItem {
  name: string
  quantity: number
  unit: string
  unit_price: number
  vat_rate: string
  source?: ServiceSource | null
  included?: number | null
}
interface PreviewLine extends SavedItem {
  measured?: number
  extra?: boolean
}
interface Preview {
  issue_date: string
  months: string[]
  lines: PreviewLine[]
  /** Miesiące z czasem z licznika, którego jeszcze nie zatwierdzono do faktury */
  pending: PendingTime[]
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
  service_items: SavedItem[]
  extra_items: SavedItem[] | null
  service_price_mode?: 'net' | 'gross'
  seller: { id: string; name: string } | null
  last_invoice: { id: string; number: string | null; status: string } | null
  conflict: PeriodConflictInfo | null
}

const SELLER_KEY = 'sk-service-fee-seller'
const VAT_OPTIONS = [
  { code: '20', label: '20%' },
  { code: '14', label: '14%' },
  { code: '7', label: '7%' },
  { code: 'zw', label: 'звільнено від ПДВ' },
  { code: 'bez', label: 'без ПДВ' },
]
const FREQ: Record<string, string> = {
  monthly: 'co miesiąc',
  quarterly: 'co kwartał',
  yearly: 'co rok',
  weekly: 'co tydzień',
}
/** Za jaki okres liczą się pozycje zmienne. */
const PERIOD_TEXT: Record<string, string> = {
  monthly: 'poprzedni miesiąc',
  quarterly: '3 poprzednie miesiące',
  yearly: '12 poprzednich miesięcy',
}

/** Pierwszy dzień następnego miesiąca: faktura za poprzedni miesiąc. */
function firstOfNextMonth() {
  const d = new Date()
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1, 12)).toISOString().slice(0, 10)
}
const itemOf = (source: ServiceSource = 'fixed'): Item => {
  const d = SOURCE_BY_KEY.get(source)!
  return {
    name: d.name,
    quantity: '1',
    unit: d.unit,
    unit_price: '',
    vat_rate: DEFAULT_VAT_RATE,
    source,
    included: '0',
  }
}
const emptyItem = () => itemOf('fixed')
const num = (v: number | string | null | undefined) => Number(String(v ?? 0).replace(',', '.')) || 0
/** Netto pozycji stałych (zmienne zależą od liczników w miesiącu). */
const netOf = (items: { quantity: number | string; unit_price: number | string; source?: ServiceSource | null }[]) =>
  items.filter(i => !isVariable(i.source)).reduce((a, i) => a + num(i.quantity) * num(i.unit_price), 0)
const hasVariable = (items: { source?: ServiceSource | null }[]) => items.some(i => isVariable(i.source))
const MONTH_NAMES = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]
const monthLabel = (m: string) => `${MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const QUICK: { source: ServiceSource; label: string }[] = [
  { source: 'fixed', label: 'Stała kwota' },
  { source: 'documents', label: 'Za dokumenty' },
  { source: 'extra_time', label: 'Dodatkowy czas' },
  { source: 'meetings', label: 'Spotkania' },
]
const zl = (n: number) => `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

const priceMode = (m: string | undefined) => (m === 'gross' ? 'brutto' : 'netto')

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
  const [preview, setPreview] = useState<Record<string, Preview | 'loading'>>({})
  const [extraFor, setExtraFor] = useState<string | null>(null)
  const [extra, setExtra] = useState({
    name: '',
    quantity: '1',
    unit: 'usł.',
    unit_price: '',
    vat_rate: DEFAULT_VAT_RATE,
  })

  const blank = useCallback(() => {
    const remembered = readSeller()
    return {
      // Bez zapamiętanej firmy biura wybiera osoba: pierwsza z listy bywa innym klientem
      seller_company_id: sellers.find(s => s.id === remembered)?.id ?? (sellers.length === 1 ? sellers[0].id : ''),
      items: [emptyItem(), { ...itemOf('documents'), included: '30' }],
      price_mode: 'net' as 'net' | 'gross',
      frequency: 'monthly',
      next_run: firstOfNextMonth(),
      sale_date_mode: 'prev_month_end',
      payment_days: '14',
      buyer_email: '',
      exemption_basis: '',
      // Domyślnie szkic: księgowa sprawdza i poprawia fakturę przed wystawieniem
      auto_issue: false,
      auto_ksef: false,
      auto_email: false,
    }
  }, [sellers])
  const [f, setF] = useState(blank)
  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) =>
    setF(p => ({ ...p, [k]: v }))
  const setItem = (i: number, patch: Partial<Item>) =>
    setF(p => ({ ...p, items: p.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }))

  const load = useCallback(async () => {
    try {
      const r = await api<{ schedules: Schedule[] }>(
        `/api/invoicing/recurring/service?client_company_id=${encodeURIComponent(client.id)}`,
      )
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
        source: i.source ?? 'fixed',
        included: String(i.included ?? 0).replace('.', ','),
      })),
      price_mode: s.service_price_mode === 'gross' ? 'gross' : 'net',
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
        items: f.items.map(i => ({
          ...i,
          unit_price: i.unit_price.replace(',', '.'),
          quantity: i.quantity.replace(',', '.'),
          included: i.included.replace(',', '.'),
        })),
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
        await api('/api/invoicing/recurring/service', {
          method: 'PUT',
          body: JSON.stringify({ ...rest, id: editing.id }),
        })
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

  const showPreview = async (s: Schedule) => {
    if (preview[s.id] && preview[s.id] !== 'loading') {
      setPreview(p => {
        const { [s.id]: _x, ...rest } = p
        return rest
      })
      return
    }
    setPreview(p => ({ ...p, [s.id]: 'loading' }))
    try {
      const r = await api<Preview>(`/api/invoicing/recurring/service?preview=${encodeURIComponent(s.id)}`)
      setPreview(p => ({ ...p, [s.id]: r }))
    } catch (e) {
      toast.error((e as Error).message)
      setPreview(p => {
        const { [s.id]: _x, ...rest } = p
        return rest
      })
    }
  }

  const saveExtras = async (s: Schedule, items: SavedItem[]) => {
    await api('/api/invoicing/recurring/service', {
      method: 'PUT',
      body: JSON.stringify({ id: s.id, extra_items: items }),
    })
    setSchedules(prev => prev?.map(x => (x.id === s.id ? { ...x, extra_items: items } : x)) ?? prev)
    setPreview(p => {
      const { [s.id]: _x, ...rest } = p
      return rest
    })
  }

  const addExtra = async (s: Schedule) => {
    const item: SavedItem = {
      name: extra.name.trim(),
      quantity: num(extra.quantity),
      unit: extra.unit.trim() || 'usł.',
      unit_price: num(extra.unit_price),
      vat_rate: extra.vat_rate,
    }
    if (!item.name || item.quantity <= 0) return toast.error('Podaj nazwę i ilość')
    try {
      await saveExtras(s, [...(s.extra_items ?? []), item])
      setExtra({ name: '', quantity: '1', unit: 'usł.', unit_price: '', vat_rate: DEFAULT_VAT_RATE })
      setExtraFor(null)
      toast.success('Dopisano do najbliższej faktury')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const removeExtra = async (s: Schedule, idx: number) => {
    try {
      await saveExtras(
        s,
        (s.extra_items ?? []).filter((_, j) => j !== idx),
      )
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const changeSource = (i: number, source: ServiceSource) => {
    const cur = f.items[i]
    const wasDefault = !cur.name.trim() || SERVICE_SOURCES.some(d => d.name === cur.name)
    const d = SOURCE_BY_KEY.get(source)!
    setItem(i, {
      source,
      unit: d.unit,
      ...(wasDefault ? { name: d.name } : {}),
      ...(isVariable(source) ? {} : { quantity: cur.quantity || '1' }),
    })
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
  const mode = priceMode(f.price_mode)
  const variable = hasVariable(f.items)
  const overlaps = overlappingSources(f.items)
  const periodMonths = billingMonths(f.next_run || firstOfNextMonth(), f.frequency).length
  const canSave = net > 0 || (variable && f.items.some(i => isVariable(i.source) && num(i.unit_price) > 0))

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
                <p className="text-xs text-destructive">
                  Dodaj najpierw firmę biura w „Moi klienci”, żeby mogła wystawiać faktury.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Pozycje</Label>
                <div className="flex items-center gap-2 text-sm">
                  Ceny w cenniku:
                  <Select value={f.price_mode} onValueChange={v => set('price_mode', v as 'net' | 'gross')}>
                    <SelectTrigger className="h-8 w-32" aria-label="Ceny w cenniku">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="net">NETTO</SelectItem>
                      <SelectItem value="gross">BRUTTO</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {f.items.map((it, i) => {
                const v = isVariable(it.source)
                return (
                  <div key={i} className="space-y-2 rounded-lg border p-2">
                    <div className="grid grid-cols-12 gap-2">
                      <Select value={it.source} onValueChange={val => changeSource(i, val as ServiceSource)}>
                        <SelectTrigger className="col-span-11 sm:col-span-4" aria-label="Rodzaj pozycji">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {SERVICE_SOURCES.map(o => (
                            <SelectItem key={o.key} value={o.key}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        className="col-span-12 sm:col-span-7 sm:order-none order-last"
                        value={it.name}
                        onChange={e => setItem(i, { name: e.target.value })}
                        placeholder="Nazwa usługi na fakturze"
                        aria-label="Nazwa usługi"
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="col-span-1"
                        disabled={f.items.length === 1}
                        onClick={() =>
                          set(
                            'items',
                            f.items.filter((_, j) => j !== i),
                          )
                        }
                        aria-label="Usuń pozycję"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-12 items-center gap-2">
                      {v ? (
                        <label className="col-span-6 flex items-center gap-2 text-xs text-muted-foreground sm:col-span-4">
                          W abonamencie na miesiąc
                          <Input
                            className="h-8 w-16 px-2"
                            value={it.included}
                            onChange={e => setItem(i, { included: e.target.value })}
                            inputMode="decimal"
                            aria-label="Ile w abonamencie (bez dopłaty)"
                          />
                          {it.unit}
                        </label>
                      ) : (
                        <label className="col-span-6 flex items-center gap-2 text-xs text-muted-foreground sm:col-span-4">
                          Ilość
                          <Input
                            className="h-8 w-16 px-2"
                            value={it.quantity}
                            onChange={e => setItem(i, { quantity: e.target.value })}
                            inputMode="decimal"
                            aria-label="Ilość"
                          />
                        </label>
                      )}
                      <label className="col-span-6 flex items-center gap-2 text-xs text-muted-foreground sm:col-span-5">
                        {v ? `Cena ${mode} za ${it.unit}` : `Cena ${mode}`}
                        <Input
                          className="h-8 w-24"
                          value={it.unit_price}
                          onChange={e => setItem(i, { unit_price: e.target.value })}
                          inputMode="decimal"
                          placeholder="0,00"
                          aria-label={`Cena ${mode}`}
                        />
                      </label>
                      <Select value={it.vat_rate} onValueChange={val => setItem(i, { vat_rate: val })}>
                        <SelectTrigger className="col-span-6 h-8 sm:col-span-3" aria-label="Stawka VAT">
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
                    </div>
                    {v && (
                      <p className="text-xs text-muted-foreground">
                        Ilość liczy się sama za {PERIOD_TEXT[f.frequency] ?? PERIOD_TEXT.monthly}:{' '}
                        {SOURCE_BY_KEY.get(it.source)?.hint} Na fakturę idzie tylko nadwyżka ponad abonament
                        {periodMonths > 1 && num(it.included) > 0
                          ? ` (${it.included} na miesiąc × ${periodMonths} = ${includedFor({ included: num(it.included) }, periodMonths)})`
                          : ''}
                        ; gdy jej nie ma, pozycja się nie pojawia. Gdy cała faktura wychodzi na zero, nie powstaje, a
                        harmonogram przechodzi do następnego okresu.
                      </p>
                    )}
                  </div>
                )
              })}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {QUICK.map(q => (
                    <Button
                      key={q.source}
                      variant="outline"
                      size="sm"
                      onClick={() => set('items', [...f.items, itemOf(q.source)])}
                    >
                      <Plus className="mr-1 h-4 w-4" /> {q.label}
                    </Button>
                  ))}
                </div>
                <span className="text-sm text-muted-foreground">
                  Stałe {mode}: {zl(net)}
                  {variable ? ' + zmienne' : ''}
                </span>
              </div>
              {overlaps.length > 0 && (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Te same dokumenty mogą być policzone dwa razy: {overlaps.join(', ')}. „Dokumenty do obróbki” to już
                  suma faktur sprzedaży i zakupu, innych dokumentów i raportów kasy. Zostaw jedną z tych pozycji, chyba
                  że tak jest w umowie.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                „{'{okres}'}” w nazwie zamieni się na miesiąc sprzedaży, np. „październik 2026”. Inne liczniki
                (pracownicy, listy płac, deklaracje ZUS, JPK…) wybierzesz w polu rodzaju pozycji.
              </p>
            </div>

            {hasZw && (
              <div className="space-y-2">
                <Label>Podstawa zwolnienia z VAT</Label>
                <Input
                  aria-label="Podstawa zwolnienia z VAT"
                  value={f.exemption_basis}
                  onChange={e => set('exemption_basis', e.target.value)}
                  placeholder="art. 113 ust. 1 ustawy o VAT"
                />
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Częstotliwość</Label>
                <Select value={f.frequency} onValueChange={v => set('frequency', v)}>
                  <SelectTrigger aria-label="Częstotliwość">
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
                <Input
                  aria-label="Pierwsza faktura"
                  type="date"
                  value={f.next_run}
                  onChange={e => set('next_run', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Data sprzedaży</Label>
                <Select value={f.sale_date_mode} onValueChange={v => set('sale_date_mode', v)}>
                  <SelectTrigger aria-label="Data sprzedaży">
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
                <Input
                  aria-label="Termin płatności (dni)"
                  value={f.payment_days}
                  onChange={e => set('payment_days', e.target.value)}
                  inputMode="numeric"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>E-mail klienta do wysyłki faktury</Label>
              <Input
                aria-label="E-mail klienta do wysyłki faktury"
                value={f.buyer_email}
                onChange={e => set('buyer_email', e.target.value)}
                placeholder="np. biuro@klient.pl"
                type="email"
              />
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
                <Switch
                  checked={f.auto_email}
                  disabled={!f.auto_issue || !f.buyer_email}
                  onCheckedChange={v => set('auto_email', v)}
                />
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
                      {zl(netOf(s.service_items))} {priceMode(s.service_price_mode)}
                      {hasVariable(s.service_items) ? ' + zmienne' : ''} · {FREQ[s.frequency]}
                    </p>
                    <p className="text-xs text-muted-foreground">Wystawca: {s.seller?.name ?? '—'}</p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {s.service_items.map(i => i.name).join(', ')}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Badge variant={s.active ? 'secondary' : 'outline'}>
                        {s.active ? `następna ${s.next_run}` : 'wstrzymana'}
                      </Badge>
                      {!s.auto_issue && <Badge variant="outline">szkic</Badge>}
                      {s.auto_ksef && <Badge variant="secondary">KSeF</Badge>}
                      {s.auto_email && <Badge variant="secondary">e-mail</Badge>}
                      {s.generated_count > 0 && <Badge variant="outline">wystawiono {s.generated_count}</Badge>}
                    </div>
                    {s.conflict ? (
                      <PeriodConflict scheduleId={s.id} conflict={s.conflict} onDone={load} />
                    ) : (
                      s.last_error && <p className="mt-1 text-xs text-destructive">{s.last_error}</p>
                    )}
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

                <div className="mt-3 space-y-2 border-t pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium">Do najbliższej faktury (jednorazowo)</p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      onClick={() => setExtraFor(extraFor === s.id ? null : s.id)}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" /> Dopisz do najbliższej faktury
                    </Button>
                  </div>
                  {(s.extra_items ?? []).map((e, j) => (
                    <div key={j} className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate">
                        {e.name} · {e.quantity} {e.unit} × {zl(e.unit_price)}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => removeExtra(s, j)}
                        aria-label="Usuń pozycję jednorazową"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  {extraFor === s.id && (
                    <div className="grid grid-cols-12 gap-2">
                      <Input
                        className="col-span-12 sm:col-span-5"
                        value={extra.name}
                        onChange={e => setExtra(x => ({ ...x, name: e.target.value }))}
                        placeholder="np. Dodatkowe spotkanie 15.12"
                        aria-label="Nazwa pozycji jednorazowej"
                      />
                      <Input
                        className="col-span-3 sm:col-span-2 px-2"
                        value={extra.quantity}
                        onChange={e => setExtra(x => ({ ...x, quantity: e.target.value }))}
                        inputMode="decimal"
                        aria-label="Ilość"
                      />
                      <Input
                        className="col-span-4 sm:col-span-2"
                        value={extra.unit_price}
                        onChange={e => setExtra(x => ({ ...x, unit_price: e.target.value }))}
                        inputMode="decimal"
                        placeholder="Netto"
                        aria-label={`Cena ${priceMode(s.service_price_mode)}`}
                      />
                      <Select value={extra.vat_rate} onValueChange={v => setExtra(x => ({ ...x, vat_rate: v }))}>
                        <SelectTrigger className="col-span-5 sm:col-span-3" aria-label="Stawka VAT">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {VAT_OPTIONS.filter(o => o.code !== 'zw' || s.service_exemption_basis).map(o => (
                            <SelectItem key={o.code} value={o.code}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button size="sm" className="col-span-12" onClick={() => addExtra(s)}>
                        Dopisz
                      </Button>
                    </div>
                  )}
                  <Button variant="outline" size="sm" className="h-7" onClick={() => showPreview(s)}>
                    {preview[s.id] === 'loading' ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Eye className="mr-1 h-3.5 w-3.5" />
                    )}
                    {preview[s.id] && preview[s.id] !== 'loading' ? 'Ukryj podgląd' : 'Podgląd najbliższej faktury'}
                  </Button>
                  {preview[s.id] &&
                    preview[s.id] !== 'loading' &&
                    (() => {
                      const p = preview[s.id] as Preview
                      const total = p.lines.reduce((a, l) => a + l.quantity * l.unit_price, 0)
                      return (
                        <div className="rounded-md bg-muted/50 p-2 text-xs">
                          <p className="mb-1 text-muted-foreground">
                            Faktura z dnia {p.issue_date}
                            {p.months.length
                              ? `, ilości za: ${p.months.map(monthLabel).join(', ')} (stan na dziś)`
                              : ''}
                          </p>
                          {p.pending.length > 0 && (
                            <p className="mb-1 text-amber-700 dark:text-amber-300">
                              Czas w programie bez zatwierdzenia:{' '}
                              {p.pending.map(x => `${monthLabel(x.month)} (${formatMinutes(x.minutes)})`).join(', ')}.
                              Zatwierdź go w Czas pracy i rentowność → „Rentowność klientów”, inaczej faktura poczeka.
                            </p>
                          )}
                          {p.lines.map((l, j) => (
                            <div key={j} className="flex justify-between gap-2">
                              <span className="min-w-0">
                                {l.name}
                                {l.extra ? ' (jednorazowo)' : ''}
                                {l.measured != null
                                  ? ` · policzono ${l.measured}, w abonamencie ${l.included ?? 0}`
                                  : ''}
                              </span>
                              <span className="shrink-0 tabular-nums">
                                {l.quantity} × {zl(l.unit_price)}
                              </span>
                            </div>
                          ))}
                          {p.lines.length === 0 && (
                            <p>Brak pozycji do zafakturowania – faktura za ten okres nie powstanie.</p>
                          )}
                          <p className="mt-1 text-right font-medium">
                            Razem {priceMode(s.service_price_mode)}: {zl(total)}
                          </p>
                        </div>
                      )
                    })()}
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
            <Button onClick={save} disabled={saving || !f.seller_company_id || !canSave}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing === 'new' ? 'Ustaw fakturę cykliczną' : 'Zapisz'}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
