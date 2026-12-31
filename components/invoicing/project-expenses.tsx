'use client'

import { useState } from 'react'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from './api'
import { money } from './invoice-payments-panel'
import { todayInCountry } from '@/lib/today'

export interface ProjectExpenseRow {
  id: string
  expense_date: string
  title: string
  contractor: string | null
  payment_method: 'cash' | 'transfer' | 'card' | 'other' | null
  amount: number
  notes: string | null
}

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: 'gotówka',
  transfer: 'przelew',
  card: 'karta',
  other: 'inna',
}

interface FormValues {
  expense_date: string
  title: string
  contractor: string
  payment_method: string
  amount: string
  notes: string
}

const today = () => todayInCountry()
const emptyForm = (): FormValues => ({
  expense_date: today(),
  title: '',
  contractor: '',
  payment_method: '',
  amount: '',
  notes: '',
})
const toForm = (e: ProjectExpenseRow): FormValues => ({
  expense_date: e.expense_date,
  title: e.title,
  contractor: e.contractor ?? '',
  payment_method: e.payment_method ?? '',
  amount: String(e.amount).replace('.', ','),
  notes: e.notes ?? '',
})

/** Wydatki bez faktur w projekcie poza księgami (np. remont własnego domu). */
export function ProjectExpenses({
  projectId,
  expenses,
  total,
  onChanged,
}: {
  projectId: string
  expenses: ProjectExpenseRow[]
  total: number
  onChanged: () => Promise<void> | void
}) {
  const [form, setForm] = useState<FormValues | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof FormValues) => (e: { target: { value: string } }) =>
    setForm(prev => (prev ? { ...prev, [k]: e.target.value } : prev))

  const save = async () => {
    if (!form) return
    setBusy(true)
    try {
      await api(editId ? `/api/projects/${projectId}/expenses/${editId}` : `/api/projects/${projectId}/expenses`, {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify(form),
      })
      toast.success(editId ? 'Zapisano wydatek' : 'Dodano wydatek')
      setForm(null)
      setEditId(null)
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (e: ProjectExpenseRow) => {
    if (!window.confirm(`Usunąć wydatek „${e.title}” (${money(e.amount)})?`)) return
    setBusy(true)
    try {
      await api(`/api/projects/${projectId}/expenses/${e.id}`, { method: 'DELETE' })
      toast.success('Usunięto wydatek')
      await onChanged()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Wydatki poza księgami</h2>
          <p className="text-xs text-muted-foreground">
            Wpisywane ręcznie, bez faktur. Nie trafiają do KPiR, VAT ani kosztów firmy.
          </p>
        </div>
        {!form && (
          <Button
            size="sm"
            onClick={() => {
              setEditId(null)
              setForm(emptyForm())
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Dodaj wydatek
          </Button>
        )}
      </div>

      {form && (
        <form
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-6"
          onSubmit={e => {
            e.preventDefault()
            save()
          }}
        >
          <div className="space-y-1 sm:col-span-2">
            <Label>Data</Label>
            <Input aria-label="Data" type="date" value={form.expense_date} onChange={set('expense_date')} />
          </div>
          <div className="space-y-1 sm:col-span-4">
            <Label>Za co</Label>
            <Input
              aria-label="Za co"
              required
              value={form.title}
              onChange={set('title')}
              placeholder="np. wyburzenia, płytki do łazienki"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Komu (kto, sklep)</Label>
            <Input
              aria-label="Komu (kto, sklep)"
              value={form.contractor}
              onChange={set('contractor')}
              placeholder="np. Szymon"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Forma płatności</Label>
            <select
              aria-label="Forma płatności"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={form.payment_method}
              onChange={set('payment_method')}
            >
              <option value="">—</option>
              <option value="cash">gotówka</option>
              <option value="transfer">przelew</option>
              <option value="card">karta</option>
              <option value="other">inna</option>
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Kwota (грн)</Label>
            <Input
              aria-label="Kwota (грн)"
              required
              inputMode="decimal"
              value={form.amount}
              onChange={set('amount')}
              placeholder="np. 3980"
            />
          </div>
          <div className="space-y-1 sm:col-span-6">
            <Label>Uwagi</Label>
            <Input aria-label="Uwagi" value={form.notes} onChange={set('notes')} />
          </div>
          <div className="flex gap-2 sm:col-span-6">
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {editId ? 'Zapisz' : 'Dodaj'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setForm(null)
                setEditId(null)
              }}
            >
              Anuluj
            </Button>
          </div>
        </form>
      )}

      {expenses.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Brak wydatków. „Dodaj wydatek” zapisuje zakup albo zapłatę wykonawcy bez faktury.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Data</th>
                <th className="px-3 py-2 font-medium">Za co</th>
                <th className="px-3 py-2 font-medium">Komu</th>
                <th className="px-3 py-2 font-medium">Płatność</th>
                <th className="px-3 py-2 text-right font-medium">Kwota</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {expenses.map(e => (
                <tr key={e.id} className="border-t">
                  <td className="whitespace-nowrap px-3 py-2">{e.expense_date}</td>
                  <td className="px-3 py-2">
                    {e.title}
                    {e.notes && <p className="text-xs text-muted-foreground">{e.notes}</p>}
                  </td>
                  <td className="px-3 py-2">{e.contractor ?? '—'}</td>
                  <td className="px-3 py-2">{e.payment_method ? PAYMENT_METHOD_LABEL[e.payment_method] : '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(e.amount)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Popraw"
                      disabled={busy}
                      onClick={() => {
                        setEditId(e.id)
                        setForm(toForm(e))
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Usuń"
                      disabled={busy}
                      onClick={() => remove(e)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/30 font-medium">
                <td className="px-3 py-2" colSpan={4}>
                  Razem
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}
