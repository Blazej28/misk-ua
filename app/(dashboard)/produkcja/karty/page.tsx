'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, IdCard, Loader2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { unitStatusLabel, warrantyUntil, type ProductUnit } from '@/lib/produkcja/core'

type Row = ProductUnit & { open_nc: number; matched_by_batch: boolean }
type Opt = { id: string; name: string }
const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  in_production: 'outline',
  quality_check: 'default',
  ready: 'secondary',
  shipped: 'secondary',
  in_service: 'default',
  scrapped: 'destructive',
}

export default function ProductCardsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [projects, setProjects] = useState<Opt[]>([])
  const [products, setProducts] = useState<Opt[]>([])
  const [q, setQ] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    serial_number: '',
    product_name: '',
    order_ref: '',
    buyer_name: '',
    project_id: '',
    produced_at: '',
    warranty_months: '',
  })

  const load = useCallback(
    (query = '') => {
      if (!companyId) return
      api<{ units: Row[]; projects: Opt[]; products: Opt[]; message?: string | null }>(
        `/api/produkcja/karty?company_id=${companyId}&q=${encodeURIComponent(query)}`,
      )
        .then(r => {
          setRows(r.units)
          setProjects(r.projects)
          setProducts(r.products)
          setMessage(r.message ?? null)
        })
        .catch(e => {
          setRows([])
          toast.error((e as Error).message)
        })
    },
    [companyId],
  )
  useEffect(() => load(), [load])

  const create = async () => {
    if (!companyId) return
    setSaving(true)
    try {
      const r = await api<{ id: string }>('/api/produkcja/karty', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          company_id: companyId,
          project_id: form.project_id || null,
          produced_at: form.produced_at || null,
          warranty_months: form.warranty_months || null,
        }),
      })
      toast.success('Karta produktu zapisana')
      router.push(`/produkcja/karty/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!companyId) return null
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <IdCard className="h-6 w-6" /> Karty produktów
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Każdy wyprodukowany wyrób ma swoją kartę z numerem seryjnym: z jakich materiałów powstał (partia,
            świadectwo), kto i kiedy wykonał etapy, wyniki kontroli i gwarancja. Z karty jednym kliknięciem drukujesz
            komplet dokumentów dla klienta lub audytora.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="mr-2 h-4 w-4" /> Nowa karta produktu
        </Button>
      </div>

      {message && (
        <Card>
          <CardContent className="flex items-center gap-2 pt-6 text-sm text-amber-700">
            <AlertTriangle className="h-4 w-4" /> {message}
          </CardContent>
        </Card>
      )}

      <div className="flex max-w-xl items-center gap-2">
        <Input
          placeholder="Szukaj: numer seryjny, produkt, klient albo numer partii materiału"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && load(q)}
        />
        <Button aria-label="Szukaj" variant="outline" onClick={() => load(q)}>
          <Search className="h-4 w-4" />
        </Button>
      </div>
      {q && rows?.some(r => r.matched_by_batch) && (
        <p className="text-sm text-muted-foreground">
          Wyroby, w których użyto partii lub świadectwa „{q}”, są oznaczone znaczkiem „partia”.
        </p>
      )}

      {rows === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Nie ma jeszcze kart. Dodaj pierwszą przyciskiem „Nowa karta produktu”.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Numer seryjny</TableHead>
                <TableHead>Produkt</TableHead>
                <TableHead>Klient / zlecenie</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Gwarancja do</TableHead>
                <TableHead>Niezgodności</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(u => (
                <TableRow key={u.id} className="cursor-pointer" onClick={() => router.push(`/produkcja/karty/${u.id}`)}>
                  <TableCell className="font-medium">
                    <Link href={`/produkcja/karty/${u.id}`}>{u.serial_number}</Link>{' '}
                    {u.matched_by_batch && <Badge variant="outline">partia</Badge>}
                  </TableCell>
                  <TableCell>{u.product_name}</TableCell>
                  <TableCell className="text-sm">
                    {u.buyer_name}
                    {(u.order_ref || u.projects?.name) && (
                      <div className="text-xs text-muted-foreground">{u.order_ref || u.projects?.name}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[u.status] ?? 'outline'}>{unitStatusLabel(u.status)}</Badge>
                  </TableCell>
                  <TableCell>{d(warrantyUntil(u))}</TableCell>
                  <TableCell>{u.open_nc ? <Badge variant="destructive">{u.open_nc} otwarte</Badge> : ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nowa karta produktu</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Numer seryjny</Label>
                <Input
                  aria-label="Numer seryjny"
                  value={form.serial_number}
                  maxLength={80}
                  onChange={e => setForm({ ...form, serial_number: e.target.value })}
                />
              </div>
              <div>
                <Label>Data produkcji</Label>
                <Input
                  aria-label="Data produkcji"
                  type="date"
                  value={form.produced_at}
                  onChange={e => setForm({ ...form, produced_at: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label>Produkt</Label>
              <Input
                aria-label="Produkt"
                list="pc-products"
                value={form.product_name}
                maxLength={200}
                onChange={e => setForm({ ...form, product_name: e.target.value })}
              />
              <datalist id="pc-products">
                {products.map(p => (
                  <option key={p.id} value={p.name} />
                ))}
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Klient</Label>
                <Input
                  aria-label="Klient"
                  value={form.buyer_name}
                  onChange={e => setForm({ ...form, buyer_name: e.target.value })}
                />
              </div>
              <div>
                <Label>Numer zamówienia / zlecenia</Label>
                <Input
                  aria-label="Numer zamówienia / zlecenia"
                  value={form.order_ref}
                  onChange={e => setForm({ ...form, order_ref: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Projekt</Label>
                <Select
                  value={form.project_id || 'none'}
                  onValueChange={v => setForm({ ...form, project_id: v === 'none' ? '' : v })}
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
                <Label>Gwarancja (miesiące)</Label>
                <Input
                  aria-label="Gwarancja (miesiące)"
                  type="number"
                  min={0}
                  value={form.warranty_months}
                  onChange={e => setForm({ ...form, warranty_months: e.target.value })}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Karta dostanie listę typowych etapów i kontroli. Zmienisz ją na karcie produktu.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            <Button disabled={saving} onClick={() => void create()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Zapisz kartę
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
