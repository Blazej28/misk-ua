'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileMinus2, FilePlus2, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { InfoTip } from '@/components/personal/info-tip'
import { api } from '@/lib/http/client'
import { BuyerSearch } from '@/components/invoicing/buyer-search'
import { useApp } from '@/lib/context'
import { NOTE_KINDS, NOTE_REASONS, noteTotal, type NoteKind } from '@/lib/notes/core'
import { todayInCountry } from '@/lib/today'

interface NoteRow {
  id: string
  kind: NoteKind
  number: string
  issue_date: string
  due_date: string | null
  counterparty_name: string
  counterparty_nip: string | null
  reason: string
  title: string
  total: number
  currency: string
  status: 'issued' | 'paid' | 'cancelled'
}

const today = () => todayInCountry()
const plusDays = (iso: string, d: number) => {
  const x = new Date(iso + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + d)
  return x.toISOString().slice(0, 10)
}
const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pl = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '–')

const emptyForm = () => ({
  kind: 'debit' as NoteKind,
  issue_date: today(),
  due_date: plusDays(today(), 14),
  place: '',
  counterparty_name: '',
  counterparty_nip: '',
  counterparty_address: '',
  counterparty_email: '',
  reason: 'penalty',
  title: '',
  related_document: '',
  notes: '',
  items: [{ description: '', amount: '' }],
})

export default function NotesPage() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const companyId = activeCompany?.id
  const [rows, setRows] = useState<NoteRow[] | null>(null)
  const [missing, setMissing] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState(emptyForm)

  const load = useCallback(() => {
    if (!companyId) return
    api<{ notes: NoteRow[] }>(`/api/notes?company_id=${companyId}`)
      .then(r => setRows(r.notes))
      .catch(e => {
        setRows([])
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) setMissing((e as Error).message)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const total = useMemo(
    () =>
      noteTotal(
        f.items.map(i => ({
          description: i.description,
          amount: Number(i.amount.replace(/\s/g, '').replace(',', '.')) || 0,
        })),
      ),
    [f.items],
  )
  const reasonHint = NOTE_REASONS.find(r => r.key === f.reason)?.hint
  const set = <K extends keyof ReturnType<typeof emptyForm>>(k: K, v: ReturnType<typeof emptyForm>[K]) =>
    setF(p => ({ ...p, [k]: v }))

  const save = async () => {
    if (!companyId) return
    setBusy(true)
    try {
      const r = await api<{ id: string; number: string }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ ...f, company_id: companyId }),
      })
      toast.success(`Створено: ${NOTE_KINDS[f.kind].label.toLowerCase()} ${r.number}`)
      setF(emptyForm())
      setOpen(false)
      router.push(`/invoices/noty/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!companyId) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę.</div>

  const unpaid = (rows ?? []).filter(r => r.status === 'issued')
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          Noty obciążeniowe i uznaniowe
          <InfoTip icon="help" label="Co tu widać?">
            Nota księgowa obciąża albo uznaje kontrahenta kwotą, która nie jest sprzedażą z VAT: kara umowna,
            odszkodowanie, zwrot kosztów poniesionych za kontrahenta, kaucja. Noty to nie податкова накладна i nie idą
            do ЄРПН. Zmiana ceny, rabat albo zwrot towaru to nie nota, tylko faktura korygująca.
          </InfoTip>
        </h1>
        <Button onClick={() => setOpen(o => !o)} disabled={!!missing}>
          <Plus className="mr-1.5 h-4 w-4" /> Nowa nota
        </Button>
      </div>

      {missing && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {missing}
        </div>
      )}

      {open && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Nowa nota</CardTitle>
            <CardDescription>
              Numer nada się sam: NO/kolejny/rok dla obciążeniowych, NU/kolejny/rok dla uznaniowych.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(['debit', 'credit'] as NoteKind[]).map(k => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={f.kind === k ? 'default' : 'outline'}
                  onClick={() => set('kind', k)}
                >
                  {k === 'debit' ? <FilePlus2 className="mr-1.5 h-4 w-4" /> : <FileMinus2 className="mr-1.5 h-4 w-4" />}
                  {NOTE_KINDS[k].label}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {f.kind === 'debit'
                ? 'Obciążeniowa: kontrahent ma Ci zapłacić (np. kara umowna, zwrot kosztów).'
                : 'Uznaniowa: uznajesz kontrahentowi kwotę, którą mu oddasz albo potrącisz.'}
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label>Podstawa</Label>
                <Select value={f.reason} onValueChange={v => set('reason', v)}>
                  <SelectTrigger aria-label="Podstawa">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NOTE_REASONS.map(r => (
                      <SelectItem key={r.key} value={r.key}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Data wystawienia</Label>
                <Input
                  aria-label="Data wystawienia"
                  type="date"
                  value={f.issue_date}
                  onChange={e => set('issue_date', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Termin zapłaty</Label>
                <Input
                  aria-label="Termin zapłaty"
                  type="date"
                  value={f.due_date}
                  onChange={e => set('due_date', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Miejscowość</Label>
                <Input aria-label="Miejscowość" value={f.place} onChange={e => set('place', e.target.value)} />
              </div>
            </div>
            {reasonHint && <p className="text-xs text-muted-foreground">{reasonHint}</p>}
            <div className="space-y-1">
              <Label>Kontrahent</Label>
              <BuyerSearch
                companyId={companyId}
                onPick={b =>
                  setF(p => ({
                    ...p,
                    counterparty_name: b.name,
                    counterparty_nip: b.nip ?? b.tax_id ?? '',
                    counterparty_address: [b.address, [b.postal_code, b.city].filter(Boolean).join(' ')]
                      .filter(Boolean)
                      .join(', '),
                    counterparty_email: b.email ?? '',
                  }))
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nazwa kontrahenta</Label>
                <Input
                  aria-label="Nazwa kontrahenta"
                  value={f.counterparty_name}
                  onChange={e => set('counterparty_name', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>NIP</Label>
                <Input
                  aria-label="NIP"
                  value={f.counterparty_nip}
                  onChange={e => set('counterparty_nip', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Adres</Label>
                <Input
                  aria-label="Adres"
                  value={f.counterparty_address}
                  onChange={e => set('counterparty_address', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Dotyczy dokumentu / umowy</Label>
                <Input
                  aria-label="Dotyczy dokumentu / umowy"
                  placeholder="напр. договір № 12/2026 від 03.03.2026, п. 8"
                  value={f.related_document}
                  onChange={e => set('related_document', e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Tytuł noty (za co)</Label>
              <Input
                aria-label="Tytuł noty (za co)"
                placeholder="напр. Пеня за прострочення виконання робіт"
                value={f.title}
                onChange={e => set('title', e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Pozycje</Label>
              {f.items.map((it, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    className="flex-1"
                    placeholder="Опис, напр. 5 днів прострочення × 0,1% вартості договору"
                    value={it.description}
                    onChange={e =>
                      set(
                        'items',
                        f.items.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)),
                      )
                    }
                  />
                  <Input
                    className="w-36 text-right"
                    inputMode="decimal"
                    placeholder="Kwota"
                    value={it.amount}
                    onChange={e =>
                      set(
                        'items',
                        f.items.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)),
                      )
                    }
                  />
                  <Button
                    aria-label="Usuń"
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={f.items.length === 1}
                    onClick={() =>
                      set(
                        'items',
                        f.items.filter((_, k) => k !== i),
                      )
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => set('items', [...f.items, { description: '', amount: '' }])}
                >
                  <Plus className="mr-1 h-4 w-4" /> Pozycja
                </Button>
                <span className="text-sm font-semibold">Razem: {fmt(total)} грн</span>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Uwagi na nocie</Label>
              <Textarea
                aria-label="Uwagi na nocie"
                rows={2}
                value={f.notes}
                onChange={e => set('notes', e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Anuluj
              </Button>
              <Button onClick={save} disabled={busy}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Wystaw notę
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wystawione noty</CardTitle>
          {unpaid.length > 0 && (
            <CardDescription>
              Niezapłacone: {unpaid.length} na {fmt(unpaid.reduce((s, r) => s + Number(r.total), 0))} грн
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {rows === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nie ma jeszcze not. Kliknij „Nowa nota”.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Kontrahent</TableHead>
                  <TableHead>Tytuł</TableHead>
                  <TableHead className="text-right">Kwota</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/invoices/noty/${r.id}`)}>
                    <TableCell className="font-medium">
                      <Link href={`/invoices/noty/${r.id}`}>{r.number}</Link>
                    </TableCell>
                    <TableCell>{pl(r.issue_date)}</TableCell>
                    <TableCell>{r.counterparty_name}</TableCell>
                    <TableCell className="max-w-[280px] truncate">{r.title}</TableCell>
                    <TableCell className="text-right">
                      {r.kind === 'credit' ? '−' : ''}
                      {fmt(Number(r.total))} {r.currency === 'UAH' ? 'грн' : r.currency}
                    </TableCell>
                    <TableCell>
                      {r.status === 'paid' ? (
                        <Badge className="bg-green-100 text-green-800">zapłacona</Badge>
                      ) : r.status === 'cancelled' ? (
                        <Badge variant="secondary">anulowana</Badge>
                      ) : r.due_date && r.due_date < today() ? (
                        <Badge variant="destructive">po terminie</Badge>
                      ) : (
                        <Badge variant="outline">do zapłaty</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
