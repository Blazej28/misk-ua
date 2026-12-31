'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  MODE_LABEL,
  type LimitDefinition,
  type LimitKey,
  type LimitMode,
  type LimitSettings,
} from '@/lib/office/limits'

interface Data {
  year: number
  ready: boolean
  settings: LimitSettings
  definitions: LimitDefinition[]
  canEdit: boolean
}

const pln = (v: number) => `${Math.round(v).toLocaleString(APP_LOCALE)} грн`

/** Przycisk „Ustaw progi” z oknem: które limity pokazywać firmie i z jaką kwotą (domyślnie program dobiera sam). */
export function LimitSettingsButton({
  companyId,
  onSaved,
  size = 'sm',
}: {
  companyId: string
  onSaved?: () => void
  size?: 'sm' | 'default'
}) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Data | null>(null)
  const [draft, setDraft] = useState<Record<string, { mode: LimitMode; amount: string }>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setData(null)
    fetch(`/api/companies/${companyId}/limits`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: Data | null) => {
        setData(d)
        if (!d) return
        const next: Record<string, { mode: LimitMode; amount: string }> = {}
        for (const def of d.definitions) {
          const s = d.settings[def.key]
          next[def.key] = { mode: s?.mode ?? 'auto', amount: s?.amount ? String(s.amount).replace('.', ',') : '' }
        }
        setDraft(next)
      })
      .catch(() => setData(null))
  }, [open, companyId])

  const save = async () => {
    const settings: LimitSettings = {}
    for (const [key, v] of Object.entries(draft)) {
      const amount = Number(v.amount.replace(/\s/g, '').replace(',', '.'))
      const s: { mode?: LimitMode; amount?: number } = {}
      if (v.mode !== 'auto') s.mode = v.mode
      if (v.amount.trim() && Number.isFinite(amount) && amount > 0) s.amount = amount
      if (s.mode || s.amount) settings[key as LimitKey] = s
    }
    setSaving(true)
    try {
      const r = await fetch(`/api/companies/${companyId}/limits`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success('Zapisano progi')
      setOpen(false)
      onSaved?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const reset = () =>
    setDraft(d => Object.fromEntries(Object.keys(d).map(k => [k, { mode: 'auto' as LimitMode, amount: '' }])))

  return (
    <>
      <Button type="button" variant="outline" size={size} onClick={() => setOpen(true)}>
        <SlidersHorizontal className="mr-2 h-4 w-4" /> Ustaw progi
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Limity i progi roczne firmy</DialogTitle>
            <DialogDescription>
              Program sam dobiera limity do formy prawnej, opodatkowania i VAT firmy („Automatycznie”). Możesz limit
              zawsze pokazać, ukryć albo wpisać własną kwotę – puste pole = kwota z przepisów.
            </DialogDescription>
          </DialogHeader>
          {!data ? (
            <p className="text-sm text-muted-foreground">Wczytywanie…</p>
          ) : (
            <div className="space-y-3">
              {!data.ready && (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30">
                  Zapis progów będzie działał po aktualizacji bazy danych.
                </p>
              )}
              {data.definitions.map(def => {
                const v = draft[def.key] ?? { mode: 'auto' as LimitMode, amount: '' }
                return (
                  <div
                    key={def.key}
                    className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_170px_150px] sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{def.label}</div>
                      <div className="text-xs text-muted-foreground">
                        {pln(def.limit)} · {def.measure} · dotyczy: {def.who}.{' '}
                        <span className={def.auto ? 'text-emerald-700' : ''}>
                          {def.auto ? 'Program pokazuje go tej firmie.' : 'Program go tej firmie nie pokazuje.'}
                        </span>
                      </div>
                    </div>
                    <Select
                      value={v.mode}
                      disabled={!data.canEdit}
                      onValueChange={m => setDraft(d => ({ ...d, [def.key]: { ...v, mode: m as LimitMode } }))}
                    >
                      <SelectTrigger aria-label={`Pokazywanie: ${def.label}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(MODE_LABEL) as LimitMode[]).map(m => (
                          <SelectItem key={m} value={m}>
                            {MODE_LABEL[m]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      inputMode="decimal"
                      aria-label={`Własna kwota: ${def.label}`}
                      placeholder={Math.round(def.limit).toLocaleString(APP_LOCALE)}
                      value={v.amount}
                      disabled={!data.canEdit || v.mode === 'off'}
                      onChange={e => setDraft(d => ({ ...d, [def.key]: { ...v, amount: e.target.value } }))}
                    />
                  </div>
                )
              })}
              {!data.canEdit && (
                <p className="text-xs text-muted-foreground">Progi zmienia księgowa albo właściciel firmy.</p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2">
            {data?.canEdit && (
              <Button type="button" variant="ghost" onClick={reset}>
                Przywróć automatyczne
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Zamknij
            </Button>
            {data?.canEdit && (
              <Button type="button" onClick={save} disabled={saving}>
                {saving ? 'Zapisywanie…' : 'Zapisz progi'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
