'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, EyeOff, Loader2, Search } from 'lucide-react'
import { MODULE_KEYS, moduleLabel, type ModuleKey } from '@/lib/modules'
import { flatText } from '@/lib/modules/catalog'
import { applyTabChanges, findTabs, MENU_TABS, menuTab, tabModule, type MenuTab } from '@/lib/modules/tabs'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { useApp } from '@/lib/context'
import { moduleGranted, refreshCompanyAccess, type MyCompanyAccess } from '@/lib/use-company-access'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'

/**
 * Pojedyncze zakładki menu do ukrycia (np. „Delegowanie za granicę (A1)” bez wyłączania całych Kadr).
 * scope 'moje' – tylko menu tej osoby; 'firma' – menu wszystkich oprócz księgowej (zmienia Właściciel).
 * Ukryte są zawsze na górze z przyciskiem „Przywróć”. Dane i dostęp do ekranu zostają.
 */
export function MenuTabsSettings({
  companyId,
  access,
  scope,
}: {
  companyId: string
  access: MyCompanyAccess
  scope: 'moje' | 'firma'
}) {
  const { toast } = useToast()
  const { viewMode } = useApp()
  const [saving, setSaving] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string[]>([])
  const [local, setLocal] = useState<string[] | null>(null)
  const firm = scope === 'firma'
  const canEdit = !firm || access.isSuperAdmin || access.role === 'company_owner'
  const stored = (firm ? access.companyHiddenTabs : access.hiddenTabs) ?? []
  const hidden = local ?? stored
  const byCompany = firm ? [] : (access.companyHiddenTabs ?? [])
  const accountant = viewMode === 'accountant' || isCompanyAccountantRole(access.role)

  const list = useMemo(
    () =>
      MENU_TABS.filter(t => {
        // księgowej ukrycie w firmie nie dotyczy, więc zakładek samego Panelu księgowej nie ma na liście firmy
        if (firm ? t.menu === 'biuro' : t.menu === (accountant ? 'firma' : 'biuro')) return false
        const m = tabModule(t)
        if (m && access.modules?.[m] === false) return false
        return firm || !t.area || access.view[t.area] || moduleGranted(access, m)
      }),
    [firm, accountant, access],
  )
  const q = flatText(query).trim()
  const found = useMemo(() => {
    if (!q) return []
    const byWords = new Set(findTabs(query).map(t => t.href))
    return list.filter(t => byWords.has(t.href) || flatText(t.label).includes(` ${q}`))
  }, [q, query, list])
  const groups = [...MODULE_KEYS, null]
    .map((m: ModuleKey | null) => ({
      id: m ?? 'inne',
      title: m ? moduleLabel(m) : 'Pozostałe zakładki',
      tabs: list.filter(t => tabModule(t) === m),
    }))
    .filter(g => g.tabs.length > 0)

  const change = async (tab: MenuTab, hide: boolean) => {
    const before = hidden
    setSaving(tab.href)
    setLocal(applyTabChanges(before, { [tab.href]: hide }))
    try {
      const r = await fetch(firm ? '/api/company-modules' : '/api/company-modules/moje', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, tabs: { [tab.href]: hide } }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
      setLocal(d.tabs)
      refreshCompanyAccess(companyId)
    } catch (e) {
      setLocal(before)
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(null)
    }
  }

  const row = (t: MenuTab) => {
    const off = hidden.includes(t.href)
    const companyOff = byCompany.includes(t.href)
    const id = `tab-${scope}-${t.href}`
    return (
      <label
        key={t.href}
        htmlFor={id}
        className="flex cursor-pointer items-center justify-between gap-4 px-4 py-2.5 sm:px-6"
      >
        <span className="font-medium">{t.label}</span>
        <span className="flex shrink-0 items-center gap-2">
          {saving === t.href && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <span className="text-xs text-muted-foreground">
            {companyOff ? 'ukryta w firmie' : off ? 'ukryta' : 'w menu'}
          </span>
          <Switch
            id={id}
            checked={!off && !companyOff}
            disabled={!canEdit || saving !== null || companyOff}
            onCheckedChange={v => change(t, !v)}
            aria-label={`${t.label} ${firm ? 'w menu firmy' : 'w moim menu'}`}
          />
        </span>
      </label>
    )
  }

  const hiddenTabs = hidden.flatMap(h => menuTab(h) ?? [])
  return (
    <Card>
      <CardContent className="p-0">
        {hiddenTabs.length > 0 && (
          <div className="space-y-2 border-b bg-muted/40 px-4 py-3 sm:px-6">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <EyeOff className="h-4 w-4" /> Ukryte zakładki
            </p>
            <ul className="space-y-1.5">
              {hiddenTabs.map(t => (
                <li key={t.href} className="flex items-center justify-between gap-3 text-sm">
                  <span>{t.label}</span>
                  {canEdit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={saving !== null}
                      aria-label={`Przywróć: ${t.label}`}
                      onClick={() => change(t, false)}
                    >
                      Przywróć
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="border-b px-4 py-3 sm:px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Szukaj zakładki, np. delegowanie"
              aria-label={firm ? 'Szukaj zakładki w menu firmy' : 'Szukaj zakładki w moim menu'}
              className="pl-8"
            />
          </div>
        </div>
        {q ? (
          found.length ? (
            <div className="divide-y">{found.map(row)}</div>
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-6">Nie ma pasującej zakładki.</p>
          )
        ) : (
          <div className="divide-y">
            {groups.map(g => {
              const on = open.includes(g.id)
              return (
                <div key={g.id}>
                  <button
                    type="button"
                    aria-expanded={on}
                    onClick={() => setOpen(o => (on ? o.filter(x => x !== g.id) : [...o, g.id]))}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left font-semibold hover:bg-muted/40 sm:px-6"
                  >
                    <span>{g.title}</span>
                    <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
                      {g.tabs.length}
                      <ChevronDown className={`h-4 w-4 transition-transform ${on ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  {on && <div className="divide-y border-t">{g.tabs.map(row)}</div>}
                </div>
              )
            })}
          </div>
        )}
        {!canEdit && (
          <p className="border-t px-4 py-3 text-sm text-muted-foreground sm:px-6">
            Zakładki w menu firmy zmienia tylko właściciel firmy.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
