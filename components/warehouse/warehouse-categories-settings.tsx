'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'

export interface WarehouseCategoriesData {
  categories: string[]
  custom: boolean
  counts: Record<string, number>
  can_manage?: boolean
  moved?: number
}

/** Wczytanie i zmiany kategorii magazynu firmy (wspólne dla Ustawień programu i Magazynu). */
export function useWarehouseCategories(companyId: string | null | undefined) {
  const [data, setData] = useState<WarehouseCategoriesData | null>(null)
  const load = useCallback(async () => {
    if (!companyId) return
    try {
      setData(await api<WarehouseCategoriesData>(`/api/invoicing/warehouse/categories?company_id=${companyId}`))
    } catch {
      setData(null)
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])
  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await api<WarehouseCategoriesData>('/api/invoicing/warehouse/categories', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...body }),
      })
      setData(d => ({ ...r, can_manage: d?.can_manage }))
      return r
    },
    [companyId],
  )
  return { data, load, post }
}

/** Okienko „Nowa kategoria” (przycisk „+” w Magazynie). */
export function AddWarehouseCategoryDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onAdd: (name: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) setName('')
  }, [open])
  const save = async () => {
    if (!name.trim()) return
    setSaving(true)
    try {
      await onAdd(name.trim())
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Nowa kategoria magazynu</DialogTitle>
          <DialogDescription>
            Pojawi się na liście kategorii. Pozycje przeniesiesz do niej przyciskiem z ołówkiem albo zaznaczając kilka
            naraz.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Nazwa</Label>
          <Input
            aria-label="Nazwa"
            autoFocus
            value={name}
            placeholder="np. Laptopy"
            onChange={e => setName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && save()}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button disabled={saving || !name.trim()} onClick={save}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Dodaj
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Ustawienia programu → Kategorie magazynu: dodawanie, zmiana nazwy, kolejność, usuwanie (z przeniesieniem pozycji). */
export function WarehouseCategoriesSettings({ companyId }: { companyId: string }) {
  const { data, post } = useWarehouseCategories(companyId)
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const [moveTo, setMoveTo] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (body: Record<string, unknown>, ok?: string) => {
    setBusy(true)
    try {
      const r = await post(body)
      if (ok) toast.success(ok.replace('{n}', String(r.moved ?? 0)))
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </p>
    )

  const list = data.categories
  const move = (i: number, d: -1 | 1) => {
    const next = [...list]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    run({ action: 'reorder', names: next })
  }

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        {!data.custom && (
          <p className="text-sm text-muted-foreground">
            To domyślne kategorie dla branży firmy. Po pierwszej zmianie lista staje się własną listą firmy.
          </p>
        )}
        <div className="divide-y rounded-md border">
          {list.map((c, i) => (
            <div key={c} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              {editing === c ? (
                <>
                  <Input
                    autoFocus
                    className="h-8 flex-1"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    onKeyDown={async e => {
                      if (
                        e.key === 'Enter' &&
                        (await run({ action: 'rename', from: c, to: editName }, 'Zmieniono nazwę'))
                      )
                        setEditing(null)
                      if (e.key === 'Escape') setEditing(null)
                    }}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={busy}
                    title="Zapisz"
                    onClick={async () =>
                      (await run({ action: 'rename', from: c, to: editName }, 'Zmieniono nazwę')) && setEditing(null)
                    }
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title="Anuluj"
                    onClick={() => setEditing(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 break-words">{c}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {data.counts[c] ?? 0} poz.
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={busy || i === 0}
                    title="Wyżej"
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={busy || i === list.length - 1}
                    title="Niżej"
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title="Zmień nazwę"
                    onClick={() => {
                      setEditing(c)
                      setEditName(c)
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-destructive"
                    title="Usuń kategorię"
                    onClick={() => {
                      setRemoving(c)
                      setMoveTo(list.find(x => x !== c && /^(inne|pozostałe)$/i.test(x)) ?? '')
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            placeholder="Nowa kategoria, np. Laptopy"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={async e =>
              e.key === 'Enter' &&
              newName.trim() &&
              (await run({ action: 'add', name: newName }, 'Dodano kategorię')) &&
              setNewName('')
            }
          />
          <Button
            disabled={busy || !newName.trim()}
            onClick={async () => (await run({ action: 'add', name: newName }, 'Dodano kategorię')) && setNewName('')}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Dodaj
          </Button>
        </div>
      </CardContent>

      <Dialog open={!!removing} onOpenChange={o => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Usuń kategorię „{removing}”</DialogTitle>
            <DialogDescription>
              Pozycje magazynu nie są usuwane.{' '}
              {removing && (data.counts[removing] ?? 0) > 0
                ? `${data.counts[removing]} poz. przejdzie do wybranej kategorii.`
                : 'Kategoria jest pusta.'}
            </DialogDescription>
          </DialogHeader>
          {removing && (data.counts[removing] ?? 0) > 0 && (
            <div className="space-y-1.5">
              <Label>Przenieś pozycje do</Label>
              <Select value={moveTo || 'none'} onValueChange={v => setMoveTo(v === 'none' ? '' : v)}>
                <SelectTrigger aria-label="Przenieś pozycje do">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Bez kategorii („Inne”)</SelectItem>
                  {list
                    .filter(c => c !== removing)
                    .map(c => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Anuluj
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () =>
                (await run(
                  { action: 'delete', name: removing, move_to: moveTo || null },
                  'Usunięto kategorię (przeniesiono {n} poz.)',
                )) && setRemoving(null)
              }
            >
              Usuń kategorię
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
