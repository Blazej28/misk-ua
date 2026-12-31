'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  ClipboardList,
  Loader2,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  APPROVERS,
  approverLabel,
  poNet,
  poStatusLabel,
  type ApprovalLevel,
  type Approver,
  type PoLine,
} from '@/lib/produkcja/core'

type Order = {
  id: string
  number: string
  supplier_name: string
  supplier_nip: string | null
  project_id: string | null
  projects?: { name: string } | null
  cost_center: string | null
  lines: PoLine[]
  net_total: number
  currency: string
  needed_by: string | null
  required_documents: string | null
  notes: string | null
  status: string
  requested_by_name: string | null
  approved_by_name: string | null
  approved_at: string | null
  reject_reason: string | null
  delivery_note_number: string | null
  delivered_at: string | null
  invoice: { id: string; invoice_number: string; net_amount: number } | null
  approver: Approver
  can_approve: boolean
  created_at: string
}
type Detail = {
  order: Order & { delivery_note_id: string | null; invoice_id: string | null }
  approver_label: string
  can_approve: boolean
  notes: { id: string; number: string; issue_date: string | null }[]
  invoices: {
    id: string
    invoice_number: string
    issue_date: string
    net_amount: number
    gross_amount: number
    notes: string | null
  }[]
  match: { has_delivery: boolean; has_invoice: boolean; amount_ok: boolean | null; difference: number | null }
}
type Opt = { id: string; name: string }
type Settings = { levels: ApprovalLevel[]; cost_centers: string[] }

const money = (n: number | null | undefined, cur = 'UAH') =>
  n === null || n === undefined
    ? ''
    : `${Number(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'UAH' ? 'грн' : cur}`
const d = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline',
  to_approve: 'default',
  approved: 'secondary',
  rejected: 'destructive',
  ordered: 'secondary',
  delivered: 'secondary',
  closed: 'outline',
  cancelled: 'outline',
}
const emptyForm = () => ({
  supplier_name: '',
  supplier_nip: '',
  project_id: '',
  cost_center: '',
  needed_by: '',
  currency: 'UAH',
  required_documents: '',
  notes: '',
  lines: [{ name: '', qty: 1, unit: 'szt.', price: 0 }] as PoLine[],
})

export default function PurchaseOrdersPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [projects, setProjects] = useState<Opt[]>([])
  const [settings, setSettings] = useState<Settings>({ levels: [], cost_centers: [] })
  const [canSettings, setCanSettings] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tab, setTab] = useState('all')
  const [edit, setEdit] = useState<{ id: string | null; form: ReturnType<typeof emptyForm> } | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [busy, setBusy] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draftSettings, setDraftSettings] = useState<{ levels: ApprovalLevel[]; centers: string }>({
    levels: [],
    centers: '',
  })

  const load = useCallback(() => {
    if (!companyId) return
    api<{
      orders: Order[]
      projects: Opt[]
      settings: Settings
      me?: { can_settings: boolean }
      message?: string | null
    }>(`/api/produkcja/zamowienia?company_id=${companyId}`)
      .then(r => {
        setOrders(r.orders)
        setProjects(r.projects)
        setSettings(r.settings)
        setCanSettings(!!r.me?.can_settings)
        setMessage(r.message ?? null)
      })
      .catch(e => {
        setOrders([])
        toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(() => load(), [load])

  const openDetail = useCallback((id: string) => {
    api<Detail>(`/api/produkcja/zamowienia/${id}`)
      .then(setDetail)
      .catch(e => toast.error((e as Error).message))
  }, [])

  // Link z powiadomienia: ?otworz=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('otworz')
    if (id) openDetail(id)
  }, [openDetail])

  const saveOrder = async (submit: boolean) => {
    if (!edit || !companyId) return
    setBusy(true)
    try {
      const body = { ...edit.form, project_id: edit.form.project_id || null, needed_by: edit.form.needed_by || null }
      if (edit.id) {
        await api(`/api/produkcja/zamowienia/${edit.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        if (submit)
          await api(`/api/produkcja/zamowienia/${edit.id}`, {
            method: 'POST',
            body: JSON.stringify({ action: 'submit' }),
          })
      } else {
        await api('/api/produkcja/zamowienia', {
          method: 'POST',
          body: JSON.stringify({ ...body, company_id: companyId, submit }),
        })
      }
      toast.success(submit ? 'Zamówienie czeka na zatwierdzenie' : 'Zapisano szkic zamówienia')
      setEdit(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!detail) return
    setBusy(true)
    try {
      await api(`/api/produkcja/zamowienia/${detail.order.id}`, {
        method: 'POST',
        body: JSON.stringify({ action, ...extra }),
      })
      openDetail(detail.order.id)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const saveSettings = async () => {
    try {
      const r = await api<Settings>('/api/produkcja/zamowienia/ustawienia', {
        method: 'PUT',
        body: JSON.stringify({
          company_id: companyId,
          levels: draftSettings.levels,
          cost_centers: draftSettings.centers
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean),
        }),
      })
      setSettings(r)
      setSettingsOpen(false)
      toast.success('Zapisano progi zatwierdzania')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return null
  const list = (orders ?? []).filter(o =>
    tab === 'approve'
      ? o.status === 'to_approve'
      : tab === 'open'
        ? !['closed', 'cancelled', 'rejected'].includes(o.status)
        : true,
  )
  const toApprove = (orders ?? []).filter(o => o.can_approve).length
  const f = edit?.form
  const setF = (patch: Partial<ReturnType<typeof emptyForm>>) =>
    edit && setEdit({ ...edit, form: { ...edit.form, ...patch } })
  const setLine = (i: number, patch: Partial<PoLine>) =>
    f && setF({ lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  const o = detail?.order

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ClipboardList className="h-6 w-6" /> Zamówienia zakupu
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Zamówienie do dostawcy powstaje w programie, zatwierdza je właściwa osoba według progu kwotowego, a po
            dostawie program sprawdza, czy zamówienie, WZ od dostawcy i faktura zakupu się zgadzają.
          </p>
        </div>
        <div className="flex gap-2">
          {canSettings && (
            <Button
              variant="outline"
              onClick={() => {
                setDraftSettings({ levels: settings.levels, centers: settings.cost_centers.join('\n') })
                setSettingsOpen(true)
              }}
            >
              <Settings2 className="mr-2 h-4 w-4" /> Progi zatwierdzania
            </Button>
          )}
          <Button onClick={() => setEdit({ id: null, form: emptyForm() })}>
            <Plus className="mr-2 h-4 w-4" /> Nowe zamówienie
          </Button>
        </div>
      </div>

      {message && (
        <Card>
          <CardContent className="flex items-center gap-2 pt-6 text-sm text-amber-700">
            <AlertTriangle className="h-4 w-4" /> {message}
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="all">Wszystkie</TabsTrigger>
          <TabsTrigger value="approve">Do zatwierdzenia{toApprove ? ` (${toApprove})` : ''}</TabsTrigger>
          <TabsTrigger value="open">W realizacji</TabsTrigger>
        </TabsList>
      </Tabs>

      {orders === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : !list.length ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">Brak zamówień w tym widoku.</CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Numer</TableHead>
                <TableHead>Dostawca</TableHead>
                <TableHead>Projekt / MPK</TableHead>
                <TableHead className="text-right">Netto</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Zgodność</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map(r => {
                const diff = r.invoice
                  ? Math.abs(Number(r.invoice.net_amount) - Number(r.net_total)) >
                    Math.max(1, Number(r.net_total) * 0.01)
                  : false
                return (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                    <TableCell className="font-medium">
                      {r.number}
                      <div className="text-xs text-muted-foreground">{d(r.created_at)}</div>
                    </TableCell>
                    <TableCell>{r.supplier_name}</TableCell>
                    <TableCell className="text-sm">
                      {r.projects?.name}
                      {r.cost_center && <div className="text-xs text-muted-foreground">MPK {r.cost_center}</div>}
                    </TableCell>
                    <TableCell className="text-right">{money(r.net_total, r.currency)}</TableCell>
                    <TableCell>
                      <Badge variant={VARIANT[r.status] ?? 'outline'}>{poStatusLabel(r.status)}</Badge>
                      {r.status === 'to_approve' && (
                        <div className="text-xs text-muted-foreground">zatwierdza: {approverLabel(r.approver)}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {r.invoice ? (
                        diff ? (
                          <span className="text-red-600">faktura ≠ zamówienie</span>
                        ) : (
                          <span className="text-green-700">faktura zgodna</span>
                        )
                      ) : r.delivered_at ? (
                        'dostarczone, czeka na fakturę'
                      ) : (
                        ''
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Nowe / edycja */}
      <Dialog open={!!edit} onOpenChange={v => !v && setEdit(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{edit?.id ? 'Zmień zamówienie' : 'Nowe zamówienie zakupu'}</DialogTitle>
          </DialogHeader>
          {f && (
            <div className="grid gap-3">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="md:col-span-2">
                  <Label>Dostawca</Label>
                  <Input
                    aria-label="Dostawca"
                    value={f.supplier_name}
                    onChange={e => setF({ supplier_name: e.target.value })}
                  />
                </div>
                <div>
                  <Label>NIP dostawcy</Label>
                  <Input
                    aria-label="NIP dostawcy"
                    value={f.supplier_nip}
                    onChange={e => setF({ supplier_nip: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Projekt / zlecenie</Label>
                  <Select
                    value={f.project_id || 'none'}
                    onValueChange={v => setF({ project_id: v === 'none' ? '' : v })}
                  >
                    <SelectTrigger aria-label="Projekt / zlecenie">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">bez projektu</SelectItem>
                      {projects.map(p => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>MPK (miejsce powstawania kosztów)</Label>
                  <Input
                    aria-label="MPK (miejsce powstawania kosztów)"
                    list="po-mpk"
                    value={f.cost_center}
                    onChange={e => setF({ cost_center: e.target.value })}
                  />
                  <datalist id="po-mpk">
                    {settings.cost_centers.map(c => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <Label>Potrzebne do</Label>
                  <Input
                    aria-label="Potrzebne do"
                    type="date"
                    value={f.needed_by}
                    onChange={e => setF({ needed_by: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Pozycje</Label>
                  <Select value={f.currency} onValueChange={v => setF({ currency: v })}>
                    <SelectTrigger aria-label="Pozycje" className="w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['UAH', 'EUR', 'USD', 'GBP'].map(c => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {f.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2">
                    <Input
                      className="col-span-6"
                      placeholder="Nazwa"
                      value={l.name}
                      onChange={e => setLine(i, { name: e.target.value })}
                    />
                    <Input
                      className="col-span-2"
                      type="number"
                      step="any"
                      value={l.qty}
                      onChange={e => setLine(i, { qty: Number(e.target.value) })}
                    />
                    <Input className="col-span-1" value={l.unit} onChange={e => setLine(i, { unit: e.target.value })} />
                    <Input
                      className="col-span-2"
                      type="number"
                      step="0.01"
                      placeholder="Cena netto"
                      value={l.price}
                      onChange={e => setLine(i, { price: Number(e.target.value) })}
                    />
                    <Button
                      aria-label="Usuń"
                      size="icon"
                      variant="ghost"
                      onClick={() => setF({ lines: f.lines.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <div className="flex items-center justify-between">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setF({ lines: [...f.lines, { name: '', qty: 1, unit: 'szt.', price: 0 }] })}
                  >
                    <Plus className="mr-1 h-4 w-4" /> Pozycja
                  </Button>
                  <span className="text-sm font-medium">Razem netto: {money(poNet(f.lines), f.currency)}</span>
                </div>
              </div>
              <div>
                <Label>Wymagane dokumenty z dostawą</Label>
                <Input
                  aria-label="Wymagane dokumenty z dostawą"
                  placeholder="np. świadectwo odbioru 3.1, deklaracja zgodności, karta charakterystyki"
                  value={f.required_documents}
                  onChange={e => setF({ required_documents: e.target.value })}
                />
              </div>
              <div>
                <Label>Uwagi</Label>
                <Textarea aria-label="Uwagi" rows={2} value={f.notes} onChange={e => setF({ notes: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => void saveOrder(false)}>
              Zapisz szkic
            </Button>
            <Button disabled={busy} onClick={() => void saveOrder(true)}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Wyślij do zatwierdzenia
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Szczegóły, zatwierdzanie i dopasowanie */}
      <Dialog open={!!detail} onOpenChange={v => !v && setDetail(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {detail && o && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {o.number} · {o.supplier_name}{' '}
                  <Badge variant={VARIANT[o.status] ?? 'outline'}>{poStatusLabel(o.status)}</Badge>
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <div className="grid gap-1 md:grid-cols-2">
                  <div>Zamawia: {o.requested_by_name ?? '–'}</div>
                  <div>Projekt / MPK: {[o.projects?.name, o.cost_center].filter(Boolean).join(' · ') || '–'}</div>
                  <div>Potrzebne do: {d(o.needed_by) || '–'}</div>
                  <div>Zatwierdza: {detail.approver_label}</div>
                  {o.approved_by_name && (
                    <div>
                      {o.status === 'rejected' ? 'Odrzucił' : 'Zatwierdził'}: {o.approved_by_name}, {d(o.approved_at)}
                    </div>
                  )}
                  {o.reject_reason && <div className="text-red-600">Powód odrzucenia: {o.reject_reason}</div>}
                  {o.required_documents && (
                    <div className="md:col-span-2">Wymagane dokumenty: {o.required_documents}</div>
                  )}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Pozycja</TableHead>
                      <TableHead className="text-right">Ilość</TableHead>
                      <TableHead className="text-right">Cena</TableHead>
                      <TableHead className="text-right">Wartość</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {o.lines.map((l, i) => (
                      <TableRow key={i}>
                        <TableCell>{l.name}</TableCell>
                        <TableCell className="text-right">
                          {l.qty} {l.unit}
                        </TableCell>
                        <TableCell className="text-right">{money(l.price, o.currency)}</TableCell>
                        <TableCell className="text-right">{money(l.qty * l.price, o.currency)}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell colSpan={3} className="text-right font-medium">
                        Razem netto
                      </TableCell>
                      <TableCell className="text-right font-medium">{money(o.net_total, o.currency)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>

                {['approved', 'ordered', 'delivered', 'closed'].includes(o.status) && (
                  <div className="rounded-md border p-3">
                    <div className="mb-2 font-medium">Zgodność: zamówienie – dostawa – faktura</div>
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-5 w-5 text-green-700 dark:text-green-400" /> Zamówienie{' '}
                        {money(o.net_total, o.currency)}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          {detail.match.has_delivery ? (
                            <CheckCircle2 className="h-5 w-5 text-green-700 dark:text-green-400" />
                          ) : (
                            <Circle className="h-5 w-5 text-muted-foreground" />
                          )}{' '}
                          Dostawa {d(o.delivered_at)} {o.delivery_note_number}
                        </div>
                        {o.status !== 'closed' && (
                          <Select
                            value={o.delivery_note_id ?? 'none'}
                            onValueChange={v => {
                              const n = detail.notes.find(x => x.id === v)
                              void act('delivered', {
                                delivery_note_id: n?.id ?? null,
                                delivery_note_number: n?.number ?? null,
                                date: n?.issue_date ?? null,
                              })
                            }}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="WZ od dostawcy" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">
                                {detail.notes.length ? 'wybierz WZ od dostawcy' : 'brak WZ od tego dostawcy'}
                              </SelectItem>
                              {detail.notes.map(n => (
                                <SelectItem key={n.id} value={n.id}>
                                  {n.number} · {d(n.issue_date)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          {detail.match.has_invoice ? (
                            detail.match.amount_ok ? (
                              <CheckCircle2 className="h-5 w-5 text-green-700 dark:text-green-400" />
                            ) : (
                              <AlertTriangle className="h-5 w-5 text-red-600" />
                            )
                          ) : (
                            <Circle className="h-5 w-5 text-muted-foreground" />
                          )}{' '}
                          Faktura {o.invoice?.invoice_number}
                        </div>
                        {detail.match.has_invoice && !detail.match.amount_ok && (
                          <div className="text-xs text-red-600">
                            Różnica: {money(detail.match.difference, o.currency)} względem zamówienia
                          </div>
                        )}
                        <Select
                          value={o.invoice_id ?? 'none'}
                          onValueChange={v => void act('link_invoice', { invoice_id: v === 'none' ? null : v })}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Faktura zakupu" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">
                              {detail.invoices.length ? 'wybierz fakturę (KSeF)' : 'brak faktur od tego dostawcy'}
                            </SelectItem>
                            {detail.invoices.map(i => (
                              <SelectItem key={i.id} value={i.id}>
                                {i.invoice_number} · {d(i.issue_date)} · {money(i.net_amount)} netto
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <DialogFooter className="flex-wrap gap-2">
                {['draft', 'rejected'].includes(o.status) && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setEdit({
                          id: o.id,
                          form: {
                            supplier_name: o.supplier_name,
                            supplier_nip: o.supplier_nip ?? '',
                            project_id: o.project_id ?? '',
                            cost_center: o.cost_center ?? '',
                            needed_by: o.needed_by ?? '',
                            currency: o.currency,
                            required_documents: o.required_documents ?? '',
                            notes: o.notes ?? '',
                            lines: o.lines,
                          },
                        })
                        setDetail(null)
                      }}
                    >
                      Zmień
                    </Button>
                    <Button disabled={busy} onClick={() => void act('submit')}>
                      Wyślij do zatwierdzenia
                    </Button>
                  </>
                )}
                {o.status === 'to_approve' &&
                  (detail.can_approve ? (
                    <>
                      <Button
                        variant="outline"
                        className="text-red-600"
                        disabled={busy}
                        onClick={() => {
                          const reason = window.prompt('Dlaczego odrzucasz zamówienie?')
                          if (reason !== null) void act('reject', { reason })
                        }}
                      >
                        <X className="mr-2 h-4 w-4" /> Odrzuć
                      </Button>
                      <Button disabled={busy} onClick={() => void act('approve')}>
                        <Check className="mr-2 h-4 w-4" /> Zatwierdź
                      </Button>
                    </>
                  ) : (
                    <span className="text-sm text-muted-foreground">Czeka na: {detail.approver_label}</span>
                  ))}
                {o.status === 'approved' && (
                  <Button disabled={busy} onClick={() => void act('ordered')}>
                    Wysłane do dostawcy
                  </Button>
                )}
                {['approved', 'ordered'].includes(o.status) && (
                  <Button variant="outline" disabled={busy} onClick={() => void act('delivered')}>
                    Dostawa przyjęta
                  </Button>
                )}
                {['approved', 'ordered', 'delivered'].includes(o.status) && (
                  <Button variant="outline" disabled={busy} onClick={() => void act('close')}>
                    Rozlicz
                  </Button>
                )}
                {!['closed', 'cancelled'].includes(o.status) && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => window.confirm('Anulować zamówienie?') && void act('cancel')}
                  >
                    Anuluj zamówienie
                  </Button>
                )}
                {['closed', 'cancelled', 'rejected'].includes(o.status) && (
                  <Button variant="ghost" disabled={busy} onClick={() => void act('reopen')}>
                    Otwórz ponownie jako szkic
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Progi zatwierdzania */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Progi zatwierdzania i MPK</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Kto zatwierdza zamówienie, zależy od jego kwoty netto. Osoba, która złożyła zamówienie, nie zatwierdza go
              sama (chyba że jest Właścicielem).
            </p>
            {draftSettings.levels.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-10">do</span>
                <Input
                  className="w-32"
                  type="number"
                  placeholder="bez limitu"
                  value={l.up_to ?? ''}
                  onChange={e =>
                    setDraftSettings({
                      ...draftSettings,
                      levels: draftSettings.levels.map((x, j) =>
                        j === i ? { ...x, up_to: e.target.value === '' ? null : Number(e.target.value) } : x,
                      ),
                    })
                  }
                />
                <span>грн →</span>
                <Select
                  value={l.who}
                  onValueChange={v =>
                    setDraftSettings({
                      ...draftSettings,
                      levels: draftSettings.levels.map((x, j) => (j === i ? { ...x, who: v as Approver } : x)),
                    })
                  }
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPROVERS.map(a => (
                      <SelectItem key={a.key} value={a.key}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  aria-label="Usuń"
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    setDraftSettings({ ...draftSettings, levels: draftSettings.levels.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setDraftSettings({ ...draftSettings, levels: [...draftSettings.levels, { up_to: null, who: 'owner' }] })
              }
            >
              <Plus className="mr-1 h-4 w-4" /> Próg
            </Button>
            <div>
              <Label>Lista MPK (jedno w linii)</Label>
              <Textarea
                aria-label="Lista MPK (jedno w linii)"
                rows={4}
                value={draftSettings.centers}
                onChange={e => setDraftSettings({ ...draftSettings, centers: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => void saveSettings()}>Zapisz</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
