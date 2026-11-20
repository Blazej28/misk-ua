'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, Pencil, Plus, Tags, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from './api'
import { CATEGORY_DOT_CLASS, CategoryBadge, type CategoryRow } from './category-ui'

const COLORS = Object.keys(CATEGORY_DOT_CLASS)

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {COLORS.map(c => (
        <button
          key={c}
          type="button"
          aria-label={`Kolor ${c}`}
          onClick={() => onChange(c)}
          className={`h-5 w-5 rounded-full ${CATEGORY_DOT_CLASS[c]} ${value === c ? 'ring-2 ring-ring ring-offset-2 ring-offset-background' : ''}`}
        />
      ))}
    </div>
  )
}

/** Ustawienia: kategorie faktur zakupowych i kosztowych (dodawanie, edycja, usuwanie). */
export function CategoriesSettingsTab({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<CategoryRow[] | null>(null)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState('blue')
  const [editId, setEditId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editColor, setEditColor] = useState('slate')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ categories: CategoryRow[] }>(`/api/invoicing/categories?company_id=${companyId}`)
      setRows(r.categories)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const add = async () => {
    if (!newName.trim()) return
    setBusy(true)
    try {
      await api('/api/invoicing/categories', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, name: newName, color: newColor }),
      })
      setNewName('')
      toast.success('Dodano kategorię')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const save = async (id: string) => {
    setBusy(true)
    try {
      await api(`/api/invoicing/categories/${id}`, { method: 'PUT', body: JSON.stringify({ name: editName, color: editColor }) })
      setEditId(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (c: CategoryRow) => {
    const msg = c.invoice_count
      ? `Usunąć kategorię „${c.name}”? ${c.invoice_count} faktur(y) zostanie bez kategorii.`
      : `Usunąć kategorię „${c.name}”?`
    if (!window.confirm(msg)) return
    setBusy(true)
    try {
      await api(`/api/invoicing/categories/${c.id}`, { method: 'DELETE' })
      toast.success('Usunięto kategorię')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const move = async (index: number, dir: -1 | 1) => {
    if (!rows) return
    const j = index + dir
    if (j < 0 || j >= rows.length) return
    const next = [...rows]
    ;[next[index], next[j]] = [next[j], next[index]]
    setRows(next)
    try {
      await Promise.all(
        next.map((c, i) =>
          c.sort_order === (i + 1) * 10
            ? null
            : api(`/api/invoicing/categories/${c.id}`, { method: 'PUT', body: JSON.stringify({ sort_order: (i + 1) * 10 }) }),
        ),
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Tags className="h-4 w-4" /> Kategorie faktur zakupowych i kosztowych
        </CardTitle>
        <CardDescription>
          Kategorię wybierasz na fakturze zakupowej. Lista zakupów filtruje się po kategorii. Usunięcie kategorii nie usuwa faktur.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
          </p>
        ) : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Brak kategorii. Dodaj pierwszą poniżej.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {rows.map((c, i) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                {editId === c.id ? (
                  <>
                    <Input
                      className="h-8 max-w-xs"
                      value={editName}
                      autoFocus
                      onChange={e => setEditName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') save(c.id)
                        if (e.key === 'Escape') setEditId(null)
                      }}
                    />
                    <ColorPicker value={editColor} onChange={setEditColor} />
                    <div className="ml-auto flex gap-1">
                      <Button size="icon" variant="ghost" className="h-8 w-8" title="Zapisz" disabled={busy} onClick={() => save(c.id)}>
                        <Check className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" title="Anuluj" onClick={() => setEditId(null)}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col">
                      <button type="button" className="text-xs leading-none text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="W górę">
                        ▲
                      </button>
                      <button type="button" className="text-xs leading-none text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="W dół">
                        ▼
                      </button>
                    </div>
                    <CategoryBadge category={c} />
                    <span className="text-xs text-muted-foreground">{c.invoice_count ? `${c.invoice_count} faktur` : 'nieużywana'}</span>
                    <div className="ml-auto flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title="Edytuj"
                        onClick={() => {
                          setEditId(c.id)
                          setEditName(c.name)
                          setEditColor(c.color)
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" title="Usuń" disabled={busy} onClick={() => remove(c)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3">
          <Input
            className="h-9 max-w-xs"
            placeholder="Nowa kategoria, np. Szkolenia"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && add()}
          />
          <ColorPicker value={newColor} onChange={setNewColor} />
          <Button size="sm" className="ml-auto" disabled={busy || !newName.trim()} onClick={add}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
