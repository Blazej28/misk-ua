'use client'

import { useCallback, useEffect, useState } from 'react'
import { Archive, ArchiveRestore, Check, Layers, Loader2, Pencil, Plus, Sparkles, Tags, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from './api'
import { CATEGORY_DOT_CLASS, CategoryBadge, type CategoryRow } from './category-ui'
import { CostSpreadSelect, categoryDefaultLabel, spreadText } from './cost-spread-ui'
import { suggestSpread, type SpreadMode } from '@/lib/reports/cost-spread'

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
          className={`h-5 w-5 rounded-full transition-transform hover:scale-125 ${CATEGORY_DOT_CLASS[c]} ${value === c ? 'ring-2 ring-ring ring-offset-2 ring-offset-background' : ''}`}
        />
      ))}
    </div>
  )
}

/**
 * Ustawienia programu: kategorie faktur zakupowych i kosztowych firmy (dodawanie, zmiana nazwy i koloru,
 * kolejność, archiwizacja, usuwanie). Kategorii użytej na fakturach nie kasujemy bez wyboru:
 * albo zamiana na inną kategorię, albo archiwizacja. Zmieniać może tylko administrator (readOnly = tylko podgląd).
 */
const TEXT = {
  categories: {
    base: '/api/invoicing/categories',
    title: 'Kategorie faktur zakupowych i kosztowych',
    one: 'kategorię',
    added: 'Dodano kategorię',
    deleted: 'Usunięto kategorię',
    archived: 'Zarchiwizowano kategorię',
    restored: 'Przywrócono kategorię',
    empty: 'Brak aktywnych kategorii.',
    placeholder: 'Nowa kategoria, np. Szkolenia',
    inUse: (n: string) => `Kategoria „${n}” jest używana`,
    replace: 'Zamień na inną kategorię i usuń',
    pick: 'Wybierz kategorię',
    what: 'co zrobić z kategorią',
  },
  scopes: {
    base: '/api/invoicing/scopes',
    title: 'Zakresy',
    one: 'zakres',
    added: 'Dodano zakres',
    deleted: 'Usunięto zakres',
    archived: 'Zarchiwizowano zakres',
    restored: 'Przywrócono zakres',
    empty: 'Brak aktywnych zakresów.',
    placeholder: 'Nowy zakres, np. Malowanie',
    inUse: (n: string) => `Zakres „${n}” jest używany`,
    replace: 'Zamień na inny zakres i usuń',
    pick: 'Wybierz zakres',
    what: 'co zrobić z zakresem',
  },
  stores: {
    base: '/api/invoicing/stores',
    title: 'Sklepy',
    one: 'sklep',
    added: 'Dodano sklep',
    deleted: 'Usunięto sklep',
    archived: 'Zarchiwizowano sklep',
    restored: 'Przywrócono sklep',
    empty: 'Brak aktywnych sklepów.',
    placeholder: 'Nowy sklep, np. Castorama',
    inUse: (n: string) => `Sklep „${n}” jest używany`,
    replace: 'Zamień na inny sklep i usuń',
    pick: 'Wybierz sklep',
    what: 'co zrobić ze sklepem',
  },
} as const

export function CategoriesSettingsTab({
  companyId,
  readOnly = false,
  kind = 'categories',
}: {
  companyId: string
  readOnly?: boolean
  /** categories: kategorie kosztów (z rozłożeniem kosztu); scopes: zakresy prac; stores: sklepy */
  kind?: 'categories' | 'scopes' | 'stores'
}) {
  const T = TEXT[kind]
  const isCat = kind === 'categories'
  const [rows, setRows] = useState<CategoryRow[] | null>(null)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState('blue')
  const [editId, setEditId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editColor, setEditColor] = useState('slate')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<CategoryRow | null>(null)
  const [replaceWith, setReplaceWith] = useState('')
  const [fit, setFit] = useState<{ industry: string | null; ai: boolean }>({ industry: null, ai: false })

  const load = useCallback(async () => {
    try {
      const r = await api<{ categories: CategoryRow[]; industry?: string | null; ai_categorize?: boolean }>(
        `${T.base}?company_id=${companyId}`,
      )
      setRows(r.categories)
      if (isCat) setFit({ industry: r.industry ?? null, ai: !!r.ai_categorize })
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
      await api(T.base, {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, name: newName, color: newColor }),
      })
      setNewName('')
      toast.success(T.added)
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
      await api(`${T.base}/${id}`, { method: 'PUT', body: JSON.stringify({ name: editName, color: editColor }) })
      setEditId(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (c: CategoryRow) => {
    if (c.invoice_count) {
      // Użyta na fakturach: pytamy, na co zamienić albo czy zarchiwizować
      setReplaceWith('')
      setRemoving(c)
      return
    }
    if (!window.confirm(`Usunąć ${T.one} „${c.name}”?`)) return
    await runDelete(c, '')
  }

  const runDelete = async (c: CategoryRow, query: string) => {
    setBusy(true)
    try {
      await api(`${T.base}/${c.id}${query}`, { method: 'DELETE' })
      toast.success(query.includes('archive') ? T.archived : T.deleted)
      setRemoving(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const setArchived = async (c: CategoryRow, archived: boolean) => {
    setBusy(true)
    try {
      await api(`${T.base}/${c.id}`, { method: 'PUT', body: JSON.stringify({ archived }) })
      toast.success(archived ? T.archived : T.restored)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const setSpread = async (c: CategoryRow, mode: SpreadMode | null, months: number | null) => {
    setRows(rs => rs?.map(r => (r.id === c.id ? { ...r, cost_spread: mode, spread_months: months } : r)) ?? rs)
    try {
      await api(`${T.base}/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({ cost_spread: mode, spread_months: months }),
      })
      toast.success('Zapisano sposób rozłożenia kosztu')
    } catch (e) {
      toast.error((e as Error).message)
      await load()
    }
  }

  const active = rows?.filter(c => !c.archived) ?? []
  const archived = rows?.filter(c => c.archived) ?? []

  const move = async (index: number, dir: -1 | 1) => {
    if (!rows) return
    const j = index + dir
    if (j < 0 || j >= active.length) return
    const next = [...active]
    ;[next[index], next[j]] = [next[j], next[index]]
    setRows([...next, ...archived])
    try {
      await Promise.all(
        next.map((c, i) =>
          c.sort_order === (i + 1) * 10
            ? null
            : api(`${T.base}/${c.id}`, { method: 'PUT', body: JSON.stringify({ sort_order: (i + 1) * 10 }) }),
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
          {isCat ? <Tags className="h-4 w-4" /> : <Layers className="h-4 w-4" />} {T.title}
        </CardTitle>
        {isCat ? (
          <CardDescription>
            Każda firma ma własną listę. Kategorię wybierasz na fakturze zakupowej, a lista zakupów filtruje się po
            kategorii. Kategorii przypisanej do faktur nie da się po prostu skasować: zamieniasz ją na inną albo
            archiwizujesz. Faktury nigdy nie są usuwane. Przy każdej kategorii ustawisz, jak liczyć koszt w zestawieniu
            kosztów ogólnych: jednorazowo, jako stały koszt miesięczny albo rozłożony na kilka miesięcy (np. polisa
            roczna na 12).
            {fit.industry && (
              <span className="mt-2 flex items-start gap-1.5 text-foreground">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-500" />
                <span>
                  Lista dobrana do branży firmy: {fit.industry} (за КВЕД).
                  {fit.ai &&
                    ' AI samo przypisuje kategorie nowym fakturom zakupowym z KSeF – takie faktury mają znaczek ✦. Gdy poprawisz kategorię, AI weźmie to pod uwagę przy kolejnych.'}
                </span>
              </span>
            )}
          </CardDescription>
        ) : (
          <CardDescription>
            Zakres prac to trzecia lista przy fakturze zakupowej, obok kategorii i projektu (też przy pozycjach faktury
            „KILKA”). Każda firma ma własną listę. Zakresu przypisanego do faktur nie da się po prostu skasować:
            zamieniasz go na inny albo archiwizujesz.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {rows === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
          </p>
        ) : active.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {T.empty}
            {!readOnly && ' Dodaj pierwszą poniżej.'}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {active.map((c, i) => (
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
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title="Zapisz"
                        disabled={busy}
                        onClick={() => save(c.id)}
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title="Anuluj"
                        onClick={() => setEditId(null)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    {!readOnly && (
                      <div className="flex">
                        <button
                          type="button"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-xs leading-none text-muted-foreground hover:text-foreground disabled:opacity-30"
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                          aria-label="W górę"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-xs leading-none text-muted-foreground hover:text-foreground disabled:opacity-30"
                          disabled={i === active.length - 1}
                          onClick={() => move(i, 1)}
                          aria-label="W dół"
                        >
                          ▼
                        </button>
                      </div>
                    )}
                    <CategoryBadge category={c} />
                    <span className="text-xs text-muted-foreground">
                      {c.invoice_count ? `${c.invoice_count} faktur` : 'nieużywana'}
                    </span>
                    {isCat ? (
                      <div
                        className="ml-auto flex items-center gap-2"
                        title="Jak liczyć koszt w zestawieniu kosztów ogólnych"
                      >
                        {readOnly ? (
                          <span className="text-xs text-muted-foreground">
                            {c.cost_spread
                              ? spreadText(c.cost_spread, c.spread_months)
                              : spreadText(suggestSpread(c.name).mode, suggestSpread(c.name).months)}
                          </span>
                        ) : (
                          <CostSpreadSelect
                            compact
                            mode={c.cost_spread ?? null}
                            months={c.spread_months ?? null}
                            autoLabel={categoryDefaultLabel(c.name)}
                            disabled={busy}
                            onChange={(m, n) => setSpread(c, m, n)}
                          />
                        )}
                      </div>
                    ) : (
                      <div className="ml-auto" />
                    )}
                    {!readOnly && (
                      <div className="flex gap-1">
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
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          title="Archiwizuj"
                          disabled={busy}
                          onClick={() => setArchived(c, true)}
                        >
                          <Archive className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          title="Usuń"
                          disabled={busy}
                          onClick={() => remove(c)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {archived.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">Zarchiwizowane ({archived.length})</p>
            <ul className="divide-y rounded-lg border border-dashed">
              {archived.map(c => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2 opacity-75">
                  <CategoryBadge category={c} />
                  <span className="text-xs text-muted-foreground">
                    {c.invoice_count ? `${c.invoice_count} faktur` : 'nieużywana'}
                  </span>
                  {!readOnly && (
                    <div className="ml-auto flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8"
                        disabled={busy}
                        onClick={() => setArchived(c, false)}
                      >
                        <ArchiveRestore className="mr-1 h-4 w-4" /> Przywróć
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        title="Usuń"
                        disabled={busy}
                        onClick={() => remove(c)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3">
            <Input
              className="h-9 max-w-xs"
              placeholder={T.placeholder}
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && add()}
            />
            <ColorPicker value={newColor} onChange={setNewColor} />
            <Button size="sm" className="ml-auto" disabled={busy || !newName.trim()} onClick={add}>
              <Plus className="mr-1 h-4 w-4" /> Dodaj
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={!!removing} onOpenChange={o => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{T.inUse(removing?.name ?? '')}</DialogTitle>
            <DialogDescription>
              Ma ją {removing?.invoice_count} faktur(y). Faktury zostaną bez zmian, wybierz tylko, {T.what}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm font-medium">{T.replace}</p>
            <Select value={replaceWith} onValueChange={setReplaceWith}>
              <SelectTrigger>
                <SelectValue placeholder={T.pick} />
              </SelectTrigger>
              <SelectContent>
                {active
                  .filter(c => c.id !== removing?.id)
                  .map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT_CLASS[c.color] ?? CATEGORY_DOT_CLASS.slate}`}
                        />
                        {c.name}
                      </span>
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            {removing && !removing.archived ? (
              <Button variant="outline" disabled={busy} onClick={() => removing && runDelete(removing, '?archive=1')}>
                <Archive className="mr-1 h-4 w-4" /> Zarchiwizuj zamiast usuwać
              </Button>
            ) : (
              <span />
            )}
            <Button
              variant="destructive"
              disabled={busy || !replaceWith}
              onClick={() => removing && runDelete(removing, `?replace_with=${encodeURIComponent(replaceWith)}`)}
            >
              Zamień i usuń
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
