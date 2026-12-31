'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, Loader2, Plus, Printer, Save, Trash2 } from 'lucide-react'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  UNIT_STATUSES,
  ncStatusLabel,
  warrantyUntil,
  type ProductUnit,
  type UnitMaterial,
  type UnitParam,
  type UnitStep,
} from '@/lib/produkcja/core'

type Inv = { id: string; invoice_number: string; seller_name: string; issue_date: string; notes: string | null }
type Nc = { id: string; number: string; title: string; status: string; detected_on: string }
type Opt = { id: string; name: string }
const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const emptyMat = (): UnitMaterial => ({
  name: '',
  batch_number: null,
  certificate: null,
  supplier_name: null,
  quantity: null,
  purchase_invoice_id: null,
})
const emptyStep = (kind: 'step' | 'check'): UnitStep => ({
  kind,
  name: '',
  person: null,
  done_on: null,
  result: null,
  document_ref: null,
  notes: null,
})

export default function ProductCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [unit, setUnit] = useState<ProductUnit | null>(null)
  const [mats, setMats] = useState<UnitMaterial[]>([])
  const [steps, setSteps] = useState<UnitStep[]>([])
  const [ncs, setNcs] = useState<Nc[]>([])
  const [invoices, setInvoices] = useState<Inv[]>([])
  const [projects, setProjects] = useState<Opt[]>([])
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(unit), '/produkcja/karty')

  useEffect(() => {
    api<{
      unit: ProductUnit
      materials: UnitMaterial[]
      steps: UnitStep[]
      nonconformities: Nc[]
      invoices: Inv[]
      projects: Opt[]
    }>(`/api/produkcja/karty/${id}`)
      .then(r => {
        setUnit({ ...r.unit, parameters: Array.isArray(r.unit.parameters) ? r.unit.parameters : [] })
        setMats(r.materials)
        setSteps(r.steps)
        setNcs(r.nonconformities)
        setInvoices(r.invoices)
        setProjects(r.projects)
      })
      .catch(e => toast.error((e as Error).message))
  }, [id])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!unit)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )

  const set = <K extends keyof ProductUnit>(k: K, v: ProductUnit[K]) => {
    setUnit({ ...unit, [k]: v })
    setDirty(true)
  }
  const setMat = (i: number, patch: Partial<UnitMaterial>) => {
    setMats(mats.map((m, j) => (j === i ? { ...m, ...patch } : m)))
    setDirty(true)
  }
  const setStep = (i: number, patch: Partial<UnitStep>) => {
    setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)))
    setDirty(true)
  }
  const setParam = (i: number, patch: Partial<UnitParam>) =>
    set(
      'parameters',
      unit.parameters.map((p, j) => (j === i ? { ...p, ...patch } : p)),
    )

  const save = async () => {
    setSaving(true)
    try {
      await api(`/api/produkcja/karty/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          serial_number: unit.serial_number,
          product_name: unit.product_name,
          project_id: unit.project_id,
          order_ref: unit.order_ref,
          buyer_name: unit.buyer_name,
          status: unit.status,
          produced_at: unit.produced_at,
          shipped_at: unit.shipped_at,
          warranty_months: unit.warranty_months,
          parameters: unit.parameters,
          notes: unit.notes,
          materials: mats,
          steps,
        }),
      })
      setDirty(false)
      toast.success('Karta zapisana')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    if (!window.confirm(`Usunąć kartę ${unit.serial_number} razem z materiałami i etapami?`)) return
    try {
      await api(`/api/produkcja/karty/${id}`, { method: 'DELETE' })
      router.push('/produkcja/karty')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const print = (lang: 'pl' | 'en') => {
    if (dirty) return toast.warning('Najpierw zapisz zmiany na karcie')
    router.push(`/produkcja/karty/${id}/druk?lang=${lang}`)
  }
  const failed = steps.filter(s => s.result === 'not_ok').length
  const warranty = warrantyUntil(unit)

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
      <Link
        href="/produkcja/karty"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Karty produktów
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            {unit.product_name} <span className="text-muted-foreground">· {unit.serial_number}</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {warranty ? `Gwarancja do ${d(warranty)}` : 'Gwarancja liczy się od daty wydania'}
            {failed > 0 && <span className="ml-2 text-red-600">· {failed} kontrola z wynikiem negatywnym</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => print('pl')}>
            <Printer className="mr-2 h-4 w-4" /> Komplet dokumentów
          </Button>
          <Button variant="outline" onClick={() => print('en')}>
            <Printer className="mr-2 h-4 w-4" /> Documents (EN)
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/produkcja/niezgodnosci?nowa=1&karta=${id}`}>
              <AlertTriangle className="mr-2 h-4 w-4" /> Zgłoś niezgodność
            </Link>
          </Button>
          <Button disabled={saving || !dirty} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Zapisz
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dane wyrobu</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <div>
            <Label>Numer seryjny</Label>
            <Input
              aria-label="Numer seryjny"
              value={unit.serial_number}
              onChange={e => set('serial_number', e.target.value)}
            />
          </div>
          <div className="md:col-span-2">
            <Label>Produkt</Label>
            <Input aria-label="Produkt" value={unit.product_name} onChange={e => set('product_name', e.target.value)} />
          </div>
          <div>
            <Label>Status</Label>
            <Select value={unit.status} onValueChange={v => set('status', v as ProductUnit['status'])}>
              <SelectTrigger aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UNIT_STATUSES.map(s => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Klient</Label>
            <Input
              aria-label="Klient"
              value={unit.buyer_name ?? ''}
              onChange={e => set('buyer_name', e.target.value)}
            />
          </div>
          <div>
            <Label>Numer zamówienia / zlecenia</Label>
            <Input
              aria-label="Numer zamówienia / zlecenia"
              value={unit.order_ref ?? ''}
              onChange={e => set('order_ref', e.target.value)}
            />
          </div>
          <div>
            <Label>Projekt</Label>
            <Select value={unit.project_id ?? 'none'} onValueChange={v => set('project_id', v === 'none' ? null : v)}>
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
            <Label>Data produkcji</Label>
            <Input
              aria-label="Data produkcji"
              type="date"
              value={unit.produced_at ?? ''}
              onChange={e => set('produced_at', e.target.value || null)}
            />
          </div>
          <div>
            <Label>Data wydania</Label>
            <Input
              aria-label="Data wydania"
              type="date"
              value={unit.shipped_at ?? ''}
              onChange={e => set('shipped_at', e.target.value || null)}
            />
          </div>
          <div>
            <Label>Gwarancja (miesiące)</Label>
            <Input
              aria-label="Gwarancja (miesiące)"
              type="number"
              min={0}
              value={unit.warranty_months ?? ''}
              onChange={e => set('warranty_months', e.target.value === '' ? null : Number(e.target.value))}
            />
          </div>
          <div className="md:col-span-3">
            <Label>Uwagi</Label>
            <Textarea
              aria-label="Uwagi"
              rows={2}
              value={unit.notes ?? ''}
              onChange={e => set('notes', e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Parametry techniczne</CardTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={() => set('parameters', [...unit.parameters, { name: '', value: '' }])}
          >
            <Plus className="mr-1 h-4 w-4" /> Parametr
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {!unit.parameters.length && (
            <p className="text-sm text-muted-foreground">Np. pojemność, ciśnienie próby, wymiary, masa, kolor.</p>
          )}
          {unit.parameters.map((p, i) => (
            <div key={i} className="flex gap-2">
              <Input
                className="w-1/3"
                placeholder="Nazwa"
                value={p.name}
                onChange={e => setParam(i, { name: e.target.value })}
              />
              <Input placeholder="Wartość" value={p.value} onChange={e => setParam(i, { value: e.target.value })} />
              <Button
                aria-label="Usuń"
                size="icon"
                variant="ghost"
                onClick={() =>
                  set(
                    'parameters',
                    unit.parameters.filter((_, j) => j !== i),
                  )
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Materiały i ich świadectwa</CardTitle>
            <p className="text-xs text-muted-foreground">
              Numer partii (wytopu) i świadectwo odbioru łączą wyrób z dostawą. Po numerze partii znajdziesz na liście
              wszystkie wyroby z tej dostawy.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setMats([...mats, emptyMat()])
              setDirty(true)
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Materiał
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {!mats.length && <p className="text-sm text-muted-foreground">Brak materiałów.</p>}
          {mats.map((m, i) => (
            <div key={i} className="grid gap-2 rounded-md border p-3 md:grid-cols-6">
              <Input
                className="md:col-span-2"
                placeholder="Materiał"
                value={m.name}
                onChange={e => setMat(i, { name: e.target.value })}
              />
              <Input
                placeholder="Partia / wytop"
                value={m.batch_number ?? ''}
                onChange={e => setMat(i, { batch_number: e.target.value })}
              />
              <Input
                placeholder="Świadectwo (np. 3.1 nr …)"
                value={m.certificate ?? ''}
                onChange={e => setMat(i, { certificate: e.target.value })}
              />
              <Input
                placeholder="Dostawca"
                value={m.supplier_name ?? ''}
                onChange={e => setMat(i, { supplier_name: e.target.value })}
              />
              <Input
                placeholder="Ilość"
                value={m.quantity ?? ''}
                onChange={e => setMat(i, { quantity: e.target.value })}
              />
              <div className="flex gap-2 md:col-span-6">
                <Select
                  value={m.purchase_invoice_id ?? 'none'}
                  onValueChange={v => setMat(i, { purchase_invoice_id: v === 'none' ? null : v })}
                >
                  <SelectTrigger className="flex-1" aria-label="Faktura zakupu">
                    <SelectValue placeholder="Faktura zakupu" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">bez faktury zakupu</SelectItem>
                    {invoices.map(f => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.invoice_number} · {f.seller_name} · {d(f.issue_date)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  aria-label="Usuń"
                  size="icon"
                  variant="ghost"
                  onClick={() => {
                    setMats(mats.filter((_, j) => j !== i))
                    setDirty(true)
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Etapy i kontrole</CardTitle>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSteps([...steps, emptyStep('step')])
                setDirty(true)
              }}
            >
              <Plus className="mr-1 h-4 w-4" /> Etap
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSteps([...steps, emptyStep('check')])
                setDirty(true)
              }}
            >
              <Plus className="mr-1 h-4 w-4" /> Kontrola
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {steps.map((s, i) => (
            <div
              key={i}
              className={`grid items-center gap-2 rounded-md border p-2 md:grid-cols-12 ${s.result === 'not_ok' ? 'border-red-300 bg-red-50' : ''}`}
            >
              <Badge variant={s.kind === 'check' ? 'default' : 'outline'} className="w-fit md:col-span-1">
                {s.kind === 'check' ? 'kontrola' : 'etap'}
              </Badge>
              <Input
                className="md:col-span-4"
                placeholder="Nazwa"
                value={s.name}
                onChange={e => setStep(i, { name: e.target.value })}
              />
              <Input
                className="md:col-span-2"
                placeholder="Kto wykonał"
                value={s.person ?? ''}
                onChange={e => setStep(i, { person: e.target.value })}
              />
              <Input
                className="md:col-span-2"
                type="date"
                aria-label="Data wykonania"
                value={s.done_on ?? ''}
                onChange={e => setStep(i, { done_on: e.target.value || null })}
              />
              {s.kind === 'check' ? (
                <Select
                  value={s.result ?? 'none'}
                  onValueChange={v => setStep(i, { result: v === 'none' ? null : (v as 'ok' | 'not_ok') })}
                >
                  <SelectTrigger className="md:col-span-2" aria-label="Wynik kontroli">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">bez wyniku</SelectItem>
                    <SelectItem value="ok">pozytywny</SelectItem>
                    <SelectItem value="not_ok">negatywny</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  className="md:col-span-2"
                  placeholder="Dokument / protokół"
                  value={s.document_ref ?? ''}
                  onChange={e => setStep(i, { document_ref: e.target.value })}
                />
              )}
              <Button
                aria-label="Usuń"
                size="icon"
                variant="ghost"
                className="md:col-span-1"
                onClick={() => {
                  setSteps(steps.filter((_, j) => j !== i))
                  setDirty(true)
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              {s.kind === 'check' && (
                <Input
                  className="md:col-span-11 md:col-start-2"
                  placeholder="Numer protokołu / raportu badania"
                  value={s.document_ref ?? ''}
                  onChange={e => setStep(i, { document_ref: e.target.value })}
                />
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Niezgodności i reklamacje tego wyrobu</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {!ncs.length && <p className="text-muted-foreground">Brak.</p>}
          {ncs.map(n => (
            <Link
              key={n.id}
              href={`/produkcja/niezgodnosci?otworz=${n.id}`}
              className="flex items-center gap-2 hover:underline"
            >
              <span className="font-medium">{n.number}</span> {n.title}{' '}
              <Badge variant={n.status === 'closed' ? 'secondary' : 'destructive'}>{ncStatusLabel(n.status)}</Badge>
            </Link>
          ))}
        </CardContent>
      </Card>

      <div className="flex justify-between">
        <Button variant="ghost" className="text-red-600" onClick={() => void remove()}>
          <Trash2 className="mr-2 h-4 w-4" /> Usuń kartę
        </Button>
        <Button disabled={saving || !dirty} onClick={() => void save()}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Zapisz
        </Button>
      </div>
    </div>
  )
}
