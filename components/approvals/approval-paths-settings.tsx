'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { GitBranch, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { APPROVAL_KIND_LABELS, type ApprovalKind, type ApprovalPath, type ApprovalStep } from '@/lib/approvals/core'

interface Person {
  id: string
  name: string
  role: string
}
interface Form {
  id?: string
  kind: ApprovalKind
  name: string
  min_amount: string
  max_amount: string
  category_id: string
  active: boolean
  steps: ApprovalStep[]
}
const EMPTY: Form = {
  kind: 'purchase',
  name: '',
  min_amount: '',
  max_amount: '',
  category_id: '',
  active: true,
  steps: [{ name: 'Etap 1', approver_ids: [] }],
}

const money = (v: number | null) =>
  v === null ? null : v.toLocaleString('uk-UA', { maximumFractionDigits: 2 }) + ' грн'

/** Ustawienia faktur → „Akceptacja”: ścieżki akceptacji kosztów i sprzedaży (przed KSeF). */
export function ApprovalPathsSettings({ companyId }: { companyId: string }) {
  const [paths, setPaths] = useState<ApprovalPath[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [cats, setCats] = useState<{ id: string; name: string }[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/approvals/paths?company_id=${companyId}`)
    const j = await res.json().catch(() => ({}))
    if (res.ok) {
      setPaths(j.paths ?? [])
      setPeople(j.people ?? [])
      setCats(j.categories ?? [])
      setCanEdit(!!j.can_edit)
    }
    setLoading(false)
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const name = (id: string) => people.find(p => p.id === id)?.name ?? 'Użytkownik spoza firmy'

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      const res = await fetch(form.id ? `/api/approvals/paths/${form.id}` : '/api/approvals/paths', {
        method: form.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, company_id: companyId, category_id: form.category_id || null }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success('Zapisano ścieżkę akceptacji')
      setForm(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const toggle = async (p: ApprovalPath, active: boolean) => {
    const res = await fetch(`/api/approvals/paths/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...p, active }),
    })
    if (!res.ok) toast.error((await res.json().catch(() => ({}))).error || 'Nie udało się')
    load()
  }

  const remove = async (p: ApprovalPath) => {
    if (!confirm(`Usunąć ścieżkę „${p.name}”?`)) return
    const res = await fetch(`/api/approvals/paths/${p.id}`, { method: 'DELETE' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(j.error || 'Nie udało się usunąć')
    else toast.success('Usunięto ścieżkę')
    load()
  }

  const setStep = (i: number, patch: Partial<ApprovalStep>) =>
    setForm(f => (f ? { ...f, steps: f.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : f))

  if (loading)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </p>
    )

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GitBranch className="h-4 w-4" /> Ścieżki akceptacji
          </CardTitle>
          <CardDescription>
            Koszty: nowa faktura zakupu pasująca do ścieżki (kwota brutto, kategoria) czeka na akceptację kolejnych
            osób, a po ostatnim etapie ma status „Zaakceptowana”. Sprzedaż: faktura pasująca do ścieżki trafia do KSeF
            dopiero po akceptacji. W etapie wystarczy jedna z zaznaczonych osób. Gdy pasuje kilka ścieżek, wygrywa ta z
            kategorią, potem z wyższą kwotą „od”.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {paths.length === 0 && (
            <p className="text-sm text-muted-foreground">Brak ścieżek – faktury nie wymagają akceptacji.</p>
          )}
          {paths.map(p => (
            <div key={p.id} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.name}</span>
                  <Badge variant="outline">{APPROVAL_KIND_LABELS[p.kind]}</Badge>
                  {!p.active && <Badge variant="secondary">wyłączona</Badge>}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <Switch checked={p.active} onCheckedChange={v => toggle(p, v)} title="Aktywna" />
                    <Button
                      aria-label="Edytuj"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setForm({
                          id: p.id,
                          kind: p.kind,
                          name: p.name,
                          min_amount: p.min_amount === null ? '' : String(p.min_amount),
                          max_amount: p.max_amount === null ? '' : String(p.max_amount),
                          category_id: p.category_id ?? '',
                          active: p.active,
                          steps: p.steps,
                        })
                      }
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button aria-label="Usuń" size="sm" variant="ghost" onClick={() => remove(p)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {p.min_amount === null && p.max_amount === null
                  ? 'Każda kwota'
                  : `Brutto ${p.min_amount !== null ? `od ${money(p.min_amount)}` : ''}${p.max_amount !== null ? ` do ${money(p.max_amount)}` : ''}`}
                {p.category_id ? ` · kategoria: ${cats.find(c => c.id === p.category_id)?.name ?? '—'}` : ''}
              </p>
              <ol className="mt-1 text-sm">
                {p.steps.map((s, i) => (
                  <li key={i}>
                    {i + 1}. {s.name}:{' '}
                    <span className="text-muted-foreground">{s.approver_ids.map(name).join(', ')}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {canEdit ? (
            <Button onClick={() => setForm({ ...EMPTY, steps: [{ name: 'Etap 1', approver_ids: [] }] })}>
              <Plus className="mr-1.5 h-4 w-4" /> Dodaj ścieżkę
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">Ścieżki zmienia Właściciel albo Administrator firmy.</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Zmień ścieżkę akceptacji' : 'Nowa ścieżka akceptacji'}</DialogTitle>
            <DialogDescription>
              Etapy idą po kolei. W etapie wystarczy akceptacja jednej z zaznaczonych osób.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Rodzaj</Label>
                  <Select
                    value={form.kind}
                    onValueChange={v => setForm({ ...form, kind: v as ApprovalKind })}
                    disabled={!!form.id}
                  >
                    <SelectTrigger aria-label="Rodzaj">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="purchase">{APPROVAL_KIND_LABELS.purchase}</SelectItem>
                      <SelectItem value="sale">{APPROVAL_KIND_LABELS.sale}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Nazwa</Label>
                  <Input
                    aria-label="Nazwa"
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    placeholder="np. Koszty powyżej 5 000 грн"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Kwota brutto od (грн)</Label>
                  <Input
                    aria-label="Kwota brutto od (грн)"
                    inputMode="decimal"
                    value={form.min_amount}
                    onChange={e => setForm({ ...form, min_amount: e.target.value })}
                    placeholder="puste = każda"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Kwota brutto do (грн)</Label>
                  <Input
                    aria-label="Kwota brutto do (грн)"
                    inputMode="decimal"
                    value={form.max_amount}
                    onChange={e => setForm({ ...form, max_amount: e.target.value })}
                    placeholder="puste = bez limitu"
                  />
                </div>
                {form.kind === 'purchase' && (
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Kategoria kosztu</Label>
                    <Select
                      value={form.category_id || 'all'}
                      onValueChange={v => setForm({ ...form, category_id: v === 'all' ? '' : v })}
                    >
                      <SelectTrigger aria-label="Kategoria kosztu">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Każda kategoria</SelectItem>
                        {cats.map(c => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label>Etapy</Label>
                {form.steps.map((s, i) => (
                  <div key={i} className="space-y-2 rounded-lg border p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">{i + 1}.</span>
                      <Input value={s.name} onChange={e => setStep(i, { name: e.target.value })} className="h-8" />
                      {form.steps.length > 1 && (
                        <Button
                          aria-label="Zamknij"
                          size="sm"
                          variant="ghost"
                          onClick={() => setForm({ ...form, steps: form.steps.filter((_, j) => j !== i) })}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {people.map(p => (
                        <label key={p.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={s.approver_ids.includes(p.id)}
                            onCheckedChange={v =>
                              setStep(i, {
                                approver_ids: v ? [...s.approver_ids, p.id] : s.approver_ids.filter(x => x !== p.id),
                              })
                            }
                          />
                          {p.name} <span className="text-xs text-muted-foreground">({p.role})</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setForm({
                      ...form,
                      steps: [...form.steps, { name: `Etap ${form.steps.length + 1}`, approver_ids: [] }],
                    })
                  }
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Dodaj etap
                </Button>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
