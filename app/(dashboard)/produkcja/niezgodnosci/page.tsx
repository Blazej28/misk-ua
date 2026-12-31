'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Camera, Loader2, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { browserSupabase } from '@/lib/supabase/lazy-client'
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
  NC_KINDS,
  NC_SEVERITY,
  NC_STATUSES,
  ncKindLabel,
  ncSeverityLabel,
  ncStatusLabel,
  type NcPhoto,
} from '@/lib/produkcja/core'
import { todayInCountry } from '@/lib/today'

type Item = {
  id: string
  number: string
  kind: string
  title: string
  description: string | null
  party_name: string | null
  product_unit_id: string | null
  project_id: string | null
  purchase_order_id: string | null
  severity: string
  detected_on: string
  detected_by: string | null
  root_cause: string | null
  correction: string | null
  corrective_action: string | null
  responsible: string | null
  due_date: string | null
  cost: number | null
  status: string
  closed_at: string | null
  photos: NcPhoto[]
  product_units?: { serial_number: string; product_name: string } | null
  projects?: { name: string } | null
  purchase_orders?: { number: string; supplier_name: string } | null
}
type Form = Omit<Item, 'id' | 'number' | 'closed_at' | 'product_units' | 'projects' | 'purchase_orders' | 'cost'> & {
  id: string | null
  number?: string
  cost: string
}
const today = () => todayInCountry()
const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const emptyForm = (unitId: string | null = null): Form => ({
  id: null,
  kind: 'internal',
  title: '',
  description: '',
  party_name: '',
  product_unit_id: unitId,
  project_id: null,
  purchase_order_id: null,
  severity: 'medium',
  detected_on: today(),
  detected_by: '',
  root_cause: '',
  correction: '',
  corrective_action: '',
  responsible: '',
  due_date: '',
  cost: '',
  status: 'open',
  photos: [],
})
const SEV_VARIANT: Record<string, 'outline' | 'default' | 'destructive'> = {
  low: 'outline',
  medium: 'default',
  high: 'destructive',
}

export default function NonconformitiesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [items, setItems] = useState<Item[] | null>(null)
  const [units, setUnits] = useState<{ id: string; serial_number: string; product_name: string }[]>([])
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([])
  const [orders, setOrders] = useState<{ id: string; number: string; supplier_name: string }[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [tab, setTab] = useState('open')
  const [form, setForm] = useState<Form | null>(null)
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    if (!companyId) return
    api<{
      items: Item[]
      units: typeof units
      projects: typeof projects
      orders: typeof orders
      message?: string | null
    }>(`/api/produkcja/niezgodnosci?company_id=${companyId}`)
      .then(r => {
        setItems(r.items)
        setUnits(r.units ?? [])
        setProjects(r.projects ?? [])
        setOrders(r.orders ?? [])
        setMessage(r.message ?? null)
      })
      .catch(e => {
        setItems([])
        toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(() => load(), [load])

  const openItem = useCallback((id: string) => {
    api<{ item: Item; photo_urls: (NcPhoto & { url: string })[] }>(`/api/produkcja/niezgodnosci/${id}`)
      .then(r => {
        const it = r.item
        setForm({
          ...it,
          description: it.description ?? '',
          party_name: it.party_name ?? '',
          detected_by: it.detected_by ?? '',
          root_cause: it.root_cause ?? '',
          correction: it.correction ?? '',
          corrective_action: it.corrective_action ?? '',
          responsible: it.responsible ?? '',
          due_date: it.due_date ?? '',
          cost: it.cost === null ? '' : String(it.cost),
          photos: Array.isArray(it.photos) ? it.photos : [],
        })
        setPhotoUrls(Object.fromEntries(r.photo_urls.map(p => [p.path, p.url])))
      })
      .catch(e => toast.error((e as Error).message))
  }, [])

  // Z karty produktu: ?nowa=1&karta=<id>; z listy na karcie: ?otworz=<id>
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('otworz')) openItem(sp.get('otworz')!)
    else if (sp.get('nowa')) setForm(emptyForm(sp.get('karta')))
  }, [openItem])

  const upload = async (files: File[]) => {
    if (!form || !companyId) return
    setBusy(true)
    try {
      const added: NcPhoto[] = []
      for (const file of files) {
        const prep = await api<{ path: string; token: string }>('/api/produkcja/niezgodnosci', {
          method: 'POST',
          body: JSON.stringify({ action: 'prepare', company_id: companyId, file_name: file.name, size: file.size }),
        })
        const { error } = await (
          await browserSupabase()
        ).storage
          .from('invoice-attachments')
          .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'image/jpeg' })
        if (error) throw new Error(`Nie udało się wysłać zdjęcia: ${error.message}`)
        added.push({ path: prep.path, name: file.name })
        setPhotoUrls(u => ({ ...u, [prep.path]: URL.createObjectURL(file) }))
      }
      setForm(f => (f ? { ...f, photos: [...f.photos, ...added] } : f))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const save = async () => {
    if (!form || !companyId) return
    setBusy(true)
    try {
      const body = { ...form, due_date: form.due_date || null, cost: form.cost === '' ? null : form.cost }
      if (form.id) await api(`/api/produkcja/niezgodnosci/${form.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      else
        await api('/api/produkcja/niezgodnosci', {
          method: 'POST',
          body: JSON.stringify({ ...body, company_id: companyId }),
        })
      toast.success('Zapisano')
      setForm(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!form?.id || !window.confirm(`Usunąć ${form.number}?`)) return
    try {
      await api(`/api/produkcja/niezgodnosci/${form.id}`, { method: 'DELETE' })
      setForm(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return null
  const list = (items ?? []).filter(i =>
    tab === 'open'
      ? i.status !== 'closed'
      : tab === 'customer'
        ? i.kind === 'customer'
        : tab === 'supplier'
          ? i.kind === 'supplier'
          : true,
  )
  const t = today()
  const set = (patch: Partial<Form>) => form && setForm({ ...form, ...patch })

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ShieldAlert className="h-6 w-6" /> Niezgodności i reklamacje
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Jedno miejsce na błędy z produkcji, reklamacje do dostawców, reklamacje klientów i szkody w transporcie:
            zdjęcia z telefonu, przyczyna, co poprawiono, działanie, żeby się nie powtórzyło, kto odpowiada i do kiedy.
          </p>
        </div>
        <Button onClick={() => setForm(emptyForm())}>
          <Plus className="mr-2 h-4 w-4" /> Zgłoś niezgodność
        </Button>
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
          <TabsTrigger value="open">Otwarte</TabsTrigger>
          <TabsTrigger value="customer">Reklamacje klientów</TabsTrigger>
          <TabsTrigger value="supplier">Do dostawców</TabsTrigger>
          <TabsTrigger value="all">Wszystkie</TabsTrigger>
        </TabsList>
      </Tabs>

      {items === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : !list.length ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">Brak wpisów w tym widoku.</CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Numer</TableHead>
                <TableHead>Czego dotyczy</TableHead>
                <TableHead>Rodzaj</TableHead>
                <TableHead>Waga</TableHead>
                <TableHead>Odpowiada / termin</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map(i => {
                const late = i.status !== 'closed' && i.due_date && i.due_date < t
                return (
                  <TableRow key={i.id} className="cursor-pointer" onClick={() => openItem(i.id)}>
                    <TableCell className="font-medium">
                      {i.number}
                      <div className="text-xs text-muted-foreground">{d(i.detected_on)}</div>
                    </TableCell>
                    <TableCell>
                      {i.title}
                      <div className="text-xs text-muted-foreground">
                        {[
                          i.product_units ? `wyrób ${i.product_units.serial_number}` : null,
                          i.party_name,
                          i.purchase_orders?.number,
                          i.projects?.name,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{ncKindLabel(i.kind)}</TableCell>
                    <TableCell>
                      <Badge variant={SEV_VARIANT[i.severity] ?? 'outline'}>{ncSeverityLabel(i.severity)}</Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {i.responsible}
                      {i.due_date && (
                        <div className={late ? 'text-xs font-medium text-red-600' : 'text-xs text-muted-foreground'}>
                          {late ? 'po terminie: ' : 'do '}
                          {d(i.due_date)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={i.status === 'closed' ? 'secondary' : 'outline'}>{ncStatusLabel(i.status)}</Badge>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={!!form} onOpenChange={v => !v && setForm(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? `${form.number} · ${form.title}` : 'Zgłoś niezgodność'}</DialogTitle>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <Label>Czego dotyczy</Label>
                <Input
                  aria-label="Czego dotyczy"
                  value={form.title}
                  maxLength={200}
                  onChange={e => set({ title: e.target.value })}
                />
              </div>
              <div>
                <Label>Rodzaj</Label>
                <Select value={form.kind} onValueChange={v => set({ kind: v })}>
                  <SelectTrigger aria-label="Rodzaj">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NC_KINDS.map(k => (
                      <SelectItem key={k.key} value={k.key}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-3">
                <Label>Opis (co się stało, ile sztuk, gdzie wykryto)</Label>
                <Textarea
                  aria-label="Opis (co się stało, ile sztuk, gdzie wykryto)"
                  rows={3}
                  value={form.description ?? ''}
                  onChange={e => set({ description: e.target.value })}
                />
              </div>
              <div>
                <Label>Wyrób (karta produktu)</Label>
                <Select
                  value={form.product_unit_id ?? 'none'}
                  onValueChange={v => set({ product_unit_id: v === 'none' ? null : v })}
                >
                  <SelectTrigger aria-label="Wyrób (karta produktu)">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">bez wyrobu</SelectItem>
                    {units.map(u => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.serial_number} · {u.product_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Zamówienie zakupu</Label>
                <Select
                  value={form.purchase_order_id ?? 'none'}
                  onValueChange={v => set({ purchase_order_id: v === 'none' ? null : v })}
                >
                  <SelectTrigger aria-label="Zamówienie zakupu">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">bez zamówienia</SelectItem>
                    {orders.map(o => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.number} · {o.supplier_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Projekt</Label>
                <Select
                  value={form.project_id ?? 'none'}
                  onValueChange={v => set({ project_id: v === 'none' ? null : v })}
                >
                  <SelectTrigger aria-label="Projekt">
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
                <Label>Klient / dostawca / przewoźnik</Label>
                <Input
                  aria-label="Klient / dostawca / przewoźnik"
                  value={form.party_name ?? ''}
                  onChange={e => set({ party_name: e.target.value })}
                />
              </div>
              <div>
                <Label>Wykrył(a)</Label>
                <Input
                  aria-label="Wykrył(a)"
                  value={form.detected_by ?? ''}
                  onChange={e => set({ detected_by: e.target.value })}
                />
              </div>
              <div>
                <Label>Data wykrycia</Label>
                <Input
                  aria-label="Data wykrycia"
                  type="date"
                  value={form.detected_on}
                  onChange={e => set({ detected_on: e.target.value })}
                />
              </div>
              <div className="md:col-span-3">
                <Label>Zdjęcia</Label>
                <div className="flex flex-wrap items-center gap-2">
                  {form.photos.map(p => (
                    <div key={p.path} className="relative">
                      {photoUrls[p.path] ? (
                        <a href={photoUrls[p.path]} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photoUrls[p.path]} alt={p.name} className="h-20 w-20 rounded object-cover" />
                        </a>
                      ) : (
                        <div className="flex h-20 w-20 items-center justify-center rounded bg-muted text-xs">
                          {p.name}
                        </div>
                      )}
                      <button
                        className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 shadow"
                        onClick={() => set({ photos: form.photos.filter(x => x.path !== p.path) })}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    className="hidden"
                    onChange={e => void upload([...(e.target.files ?? [])])}
                  />
                  <Button variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Camera className="mr-2 h-4 w-4" />}
                    Dodaj zdjęcie
                  </Button>
                </div>
              </div>
              <div className="md:col-span-3">
                <Label>Przyczyna</Label>
                <Textarea
                  aria-label="Przyczyna"
                  rows={2}
                  value={form.root_cause ?? ''}
                  onChange={e => set({ root_cause: e.target.value })}
                />
              </div>
              <div className="md:col-span-3">
                <Label>Co poprawiono od razu (korekcja)</Label>
                <Textarea
                  aria-label="Co poprawiono od razu (korekcja)"
                  rows={2}
                  value={form.correction ?? ''}
                  onChange={e => set({ correction: e.target.value })}
                />
              </div>
              <div className="md:col-span-3">
                <Label>Działanie korygujące (żeby się nie powtórzyło)</Label>
                <Textarea
                  aria-label="Działanie korygujące (żeby się nie powtórzyło)"
                  rows={2}
                  value={form.corrective_action ?? ''}
                  onChange={e => set({ corrective_action: e.target.value })}
                />
              </div>
              <div>
                <Label>Odpowiada</Label>
                <Input
                  aria-label="Odpowiada"
                  value={form.responsible ?? ''}
                  onChange={e => set({ responsible: e.target.value })}
                />
              </div>
              <div>
                <Label>Termin</Label>
                <Input
                  aria-label="Termin"
                  type="date"
                  value={form.due_date ?? ''}
                  onChange={e => set({ due_date: e.target.value })}
                />
              </div>
              <div>
                <Label>Koszt (грн)</Label>
                <Input
                  aria-label="Koszt (грн)"
                  type="number"
                  step="0.01"
                  value={form.cost}
                  onChange={e => set({ cost: e.target.value })}
                />
              </div>
              <div>
                <Label>Waga</Label>
                <Select value={form.severity} onValueChange={v => set({ severity: v })}>
                  <SelectTrigger aria-label="Waga">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NC_SEVERITY.map(k => (
                      <SelectItem key={k.key} value={k.key}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Status</Label>
                <Select value={form.status} onValueChange={v => set({ status: v })}>
                  <SelectTrigger aria-label="Status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NC_STATUSES.map(k => (
                      <SelectItem key={k.key} value={k.key}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            {form?.id && (
              <Button variant="ghost" className="mr-auto text-red-600" onClick={() => void remove()}>
                <Trash2 className="mr-2 h-4 w-4" /> Usuń
              </Button>
            )}
            <Button variant="outline" onClick={() => setForm(null)}>
              Anuluj
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
