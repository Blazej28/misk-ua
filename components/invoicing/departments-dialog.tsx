'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from './api'
import type { ProductDepartment } from '@/lib/invoicing/product-departments'

type Resp = { departments: ProductDepartment[] }

/**
 * Zarządzanie działami cennika (tylko właściciel / administrator firmy): dodawanie, zmiana nazwy,
 * kolejność, usuwanie. Usunięcie działu przenosi jego pozycje do „Inne”.
 */
export function DepartmentsDialog({
  open,
  onOpenChange,
  companyId,
  departments,
  onChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  departments: ProductDepartment[]
  onChange: (d: ProductDepartment[]) => void
}) {
  const [names, setNames] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setNames(Object.fromEntries(departments.map(d => [d.id, d.name]))), [departments, open])

  const run = async (fn: () => Promise<Resp>, ok?: string) => {
    setBusy(true)
    try {
      const r = await fn()
      onChange(r.departments)
      if (ok) toast.success(ok)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const add = () => {
    if (!newName.trim()) return
    run(
      () =>
        api<Resp>('/api/invoicing/product-departments', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, name: newName }),
        }),
      'Dodano dział',
    ).then(() => setNewName(''))
  }
  const rename = (d: ProductDepartment) => {
    const name = names[d.id]?.trim()
    if (!name || name === d.name) return
    run(() =>
      api<Resp>(`/api/invoicing/product-departments/${d.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }),
    )
  }
  const remove = (d: ProductDepartment) => {
    if (!window.confirm(`Usunąć dział „${d.name}”? Jego pozycje trafią do „Inne”, nic nie zginie.`)) return
    run(
      () =>
        api<Resp>(`/api/invoicing/product-departments/${d.id}`, {
          method: 'DELETE',
        }),
      'Usunięto dział',
    )
  }
  const regular = departments.filter(d => !d.is_fallback)
  // Zamiana miejscami z sąsiadem: nadajemy kolejne numery całej liście
  const move = async (idx: number, dir: -1 | 1) => {
    const order = [...regular]
    const j = idx + dir
    if (j < 0 || j >= order.length) return
    ;[order[idx], order[j]] = [order[j], order[idx]]
    await run(async () => {
      let last: Resp = { departments }
      for (const [i, d] of order.entries()) {
        if (d.sort !== i + 1)
          last = await api<Resp>(`/api/invoicing/product-departments/${d.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ sort: i + 1 }),
          })
      }
      return last
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Działy cennika</DialogTitle>
          <DialogDescription>
            Działy grupują pozycje cennika (np. sucha zabudowa, glazura). W ofercie wybierasz dział nad listą pozycji.
            AI przypisuje nowe pozycje tylko do działów z tej listy.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {departments.map(d => {
            const idx = regular.indexOf(d)
            return (
              <div key={d.id} className="flex items-center gap-1.5">
                <Input
                  className="h-9"
                  value={names[d.id] ?? d.name}
                  disabled={busy}
                  aria-label="Nazwa działu"
                  onChange={e => setNames({ ...names, [d.id]: e.target.value })}
                  onBlur={() => rename(d)}
                  onKeyDown={e => e.key === 'Enter' && rename(d)}
                />
                {d.is_fallback ? (
                  <span className="w-[7.5rem] shrink-0 text-center text-[11px] text-muted-foreground">
                    dla pozostałych
                  </span>
                ) : (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 shrink-0"
                      aria-label="W górę"
                      disabled={busy || idx === 0}
                      onClick={() => move(idx, -1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 shrink-0"
                      aria-label="W dół"
                      disabled={busy || idx === regular.length - 1}
                      onClick={() => move(idx, 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 shrink-0"
                      aria-label="Usuń dział"
                      disabled={busy}
                      onClick={() => remove(d)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            )
          })}
          <div className="flex items-center gap-1.5 pt-2">
            <Input
              className="h-9"
              placeholder="Nowy dział, np. Elewacje"
              value={newName}
              disabled={busy}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && add()}
            />
            <Button className="h-9 shrink-0" disabled={busy || !newName.trim()} onClick={add}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />} Dodaj
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
