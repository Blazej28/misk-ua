'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { rmkStatus, type Prepayment } from '@/lib/gl/rmk'
import { todayInCountry } from '@/lib/today'

const pln = (v: number) => (v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const thisMonth = () => todayInCountry().slice(0, 7)
const EMPTY = {
  name: '',
  doc_number: '',
  cost_account: '402',
  amount: '',
  start_month: thisMonth(),
  months: '12',
  transfer: true,
}

/** Księgowość → RMK: harmonogramy rozliczania kosztów w czasie (konto 640). */
export function RmkPanel({ companyId }: { companyId: string }) {
  const [items, setItems] = useState<Prepayment[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/ksiegowosc/rmk?company_id=${companyId}`, { cache: 'no-store' })
    const j = await res.json()
    if (!res.ok) return toast.error(j.error || 'Nie udało się wczytać RMK')
    setItems(j.items ?? [])
    setCanEdit(!!j.canEdit)
    setMessage(j.ready === false ? j.message : null)
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const post = async (payload: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      const res = await fetch('/api/ksiegowosc/rmk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ...payload }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Nie udało się')
      toast.success(ok)
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
      load()
    }
  }

  const add = async () => {
    if (await post({ action: 'add', item: { ...form, months: Number(form.months) } }, 'Harmonogram RMK dodany'))
      setForm(EMPTY)
  }

  const now = thisMonth()
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Rozliczenia międzyokresowe kosztów (RMK, konto 640)</CardTitle>
          <CardDescription>
            Koszt zapłacony z góry (ubezpieczenie, licencja, prenumerata) rozlicza się w koszty co miesiąc. Zaksięguj
            fakturę jak zwykle, a tu dodaj harmonogram: w pierwszym miesiącu program przeniesie koszt na 640 (Wn 640 /
            Ma konto kosztu), a w każdym miesiącu okresu doda ratę (Wn konto kosztu / Ma 640). Dowody PK pojawiają się w
            buforze po „Generuj z dokumentów” za dany miesiąc.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {message && <p className="text-sm text-amber-700">{message}</p>}
          {canEdit && (
            <div className="grid gap-2 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <Label className="text-xs">Nazwa</Label>
                <Input
                  aria-label="Nazwa"
                  value={form.name}
                  placeholder="np. Ubezpieczenie OC samochodu"
                  onChange={e => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Numer faktury</Label>
                <Input
                  aria-label="Numer faktury"
                  value={form.doc_number}
                  onChange={e => setForm({ ...form, doc_number: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Kwota do rozliczenia (грн)</Label>
                <Input
                  aria-label="Kwota do rozliczenia (грн)"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Konto kosztu</Label>
                <Input
                  aria-label="Konto kosztu"
                  value={form.cost_account}
                  onChange={e => setForm({ ...form, cost_account: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Pierwszy miesiąc</Label>
                <Input
                  aria-label="Pierwszy miesiąc"
                  type="month"
                  value={form.start_month}
                  onChange={e => setForm({ ...form, start_month: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-xs">Liczba miesięcy</Label>
                <Input
                  aria-label="Liczba miesięcy"
                  inputMode="numeric"
                  value={form.months}
                  onChange={e => setForm({ ...form, months: e.target.value })}
                />
              </div>
              <label className="flex items-end gap-2 pb-2 text-xs">
                <Switch checked={form.transfer} onCheckedChange={v => setForm({ ...form, transfer: v })} />
                Przenieś koszt z faktury na 640
              </label>
              <div className="sm:col-span-4">
                <Button onClick={add} disabled={busy}>
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Dodaj
                  harmonogram
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      {items.length > 0 && (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Nazwa</TableHead>
                  <TableHead>Konto</TableHead>
                  <TableHead>Okres</TableHead>
                  <TableHead className="text-right">Kwota</TableHead>
                  <TableHead className="text-right">Rozliczono do {now}</TableHead>
                  <TableHead className="text-right">Zostało na 640</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map(p => {
                  const st = rmkStatus(p, now)
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        {p.name}
                        {p.doc_number && <span className="text-muted-foreground"> ({p.doc_number})</span>}
                      </TableCell>
                      <TableCell>
                        {p.cost_account} / {p.rmk_account}
                      </TableCell>
                      <TableCell>
                        {p.start_month} – {st.endMonth} ({p.months} mies.)
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pln(p.amount)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(st.settled)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(st.remaining)}</TableCell>
                      <TableCell>
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Usuń harmonogram (dowody w dzienniku zostają)"
                            onClick={() => post({ action: 'delete', id: p.id }, 'Harmonogram usunięty')}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
