'use client'

import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { PANEL_GROUP_LABEL, type PanelGroup } from '@/lib/activity/labels'

export interface CatalogData {
  panels: { path: string; label: string; group: PanelGroup }[]
  tabs: Record<string, string[]>
}
export interface CoveragePanel {
  path: string
  visits: number
  seconds: number
  tabs: { tab: string; visits: number; seconds: number }[]
}
export interface ActionItem {
  path: string
  label: string
  action: string
  clicks: number
  users: number
}

export function formatDuration(sec: number): string {
  if (!sec) return '0 min'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h) return `${h} h ${m} min`
  if (m) return `${m} min`
  return `${sec} s`
}

const GROUPS: PanelGroup[] = ['client', 'accountant', 'settings', 'other']

/**
 * Pełna lista paneli i zakładek z zaznaczeniem, co jest używane, a co nie.
 * Strony szczegółów („Pozostałe”) pokazujemy tylko, gdy ktoś na nie wchodził.
 */
export function Coverage({
  panels,
  catalog,
  compact = false,
}: {
  panels: CoveragePanel[]
  catalog: CatalogData
  compact?: boolean
}) {
  const [onlyUnused, setOnlyUnused] = useState(compact)
  const used = useMemo(() => new Map(panels.map(p => [p.path, p])), [panels])

  const groups = useMemo(() => {
    return GROUPS.map(g => {
      const items = catalog.panels
        .filter(p => p.group === g)
        .filter(p => g !== 'other' || used.has(p.path))
        .map(p => {
          const u = used.get(p.path)
          const usedTabs = new Map((u?.tabs ?? []).map(t => [t.tab, t]))
          const tabNames = [...new Set([...(catalog.tabs[p.path] ?? []), ...usedTabs.keys()])]
          const tabs = tabNames
            .map(name => ({ name, stat: usedTabs.get(name) ?? null }))
            .sort((a, b) => (b.stat?.seconds ?? -1) - (a.stat?.seconds ?? -1))
          return { ...p, stat: u ?? null, tabs }
        })
      return { group: g, items }
    }).filter(g => g.items.length)
  }, [catalog, used])

  const menuPanels = groups.filter(g => g.group !== 'other').flatMap(g => g.items)
  const usedMenu = menuPanels.filter(p => p.stat).length
  const allTabs = groups.flatMap(g => g.items.flatMap(p => p.tabs))
  const usedTabs = allTabs.filter(t => t.stat).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-300">
            Panele z menu w użyciu: {usedMenu} z {menuPanels.length}
          </Badge>
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-300">
            Zakładki w użyciu: {usedTabs} z {allTabs.length}
          </Badge>
          <Badge variant="outline" className="border-red-500/40 text-red-300">
            Nieużywane: {menuPanels.length - usedMenu} paneli, {allTabs.length - usedTabs} zakładek
          </Badge>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={onlyUnused}
            onChange={e => setOnlyUnused(e.target.checked)}
            className="accent-amber-500"
          />
          Pokaż tylko nieużywane
        </label>
      </div>

      {groups.map(g => {
        const items = onlyUnused ? g.items.filter(p => !p.stat || p.tabs.some(t => !t.stat)) : g.items
        if (!items.length) return null
        return (
          <div key={g.group}>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              {PANEL_GROUP_LABEL[g.group]}
            </div>
            <div className="divide-y divide-zinc-800/70 rounded-md border border-zinc-800">
              {items.map(p => {
                const tabs = onlyUnused && p.stat ? p.tabs.filter(t => !t.stat) : p.tabs
                return (
                  <div key={p.path} className="px-3 py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className={`min-w-0 text-sm ${p.stat ? 'text-zinc-100' : 'text-zinc-400'}`}>
                        {p.label}
                        <span className="ml-2 text-xs break-all text-zinc-600">{p.path}</span>
                      </span>
                      {p.stat ? (
                        <span className="text-xs text-emerald-300">
                          {formatDuration(p.stat.seconds)} · {p.stat.visits} wejść
                        </span>
                      ) : (
                        <Badge variant="outline" className="border-red-500/50 text-[11px] text-red-300">
                          nieużywany
                        </Badge>
                      )}
                    </div>
                    {tabs.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {tabs.map(t => (
                          <span
                            key={t.name}
                            className={`rounded-md border px-1.5 py-0.5 text-[11px] ${
                              t.stat
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                                : 'border-red-500/30 text-red-300/90'
                            }`}
                            title={
                              t.stat
                                ? `${formatDuration(t.stat.seconds)}, ${t.stat.visits} wejść`
                                : 'nikt nie otworzył tej zakładki'
                            }
                          >
                            {t.name}
                            {t.stat ? ` · ${formatDuration(t.stat.seconds)}` : ' · 0'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
      <p className="text-[11px] text-zinc-500">
        Zakładki trafiają na listę, gdy ktokolwiek (także Ty jako superadmin) otworzy dany panel, więc najpełniejszą
        listę uzyskasz, przeklikując raz wszystkie panele. Moduły wyłączone dla firmy też będą tu jako nieużywane.
      </p>
    </div>
  )
}

export function ActionsList({ actions, showUsers = true }: { actions: ActionItem[]; showUsers?: boolean }) {
  if (!actions.length) return <p className="py-3 text-center text-xs text-zinc-500">Brak kliknięć w tym okresie.</p>
  const max = Math.max(1, ...actions.map(a => a.clicks))
  return (
    <div className="space-y-1.5">
      {actions.map(a => (
        <div key={`${a.path}|${a.action}`} className="text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 truncate">
              <span className="font-medium">„{a.action}”</span>
              <span className="ml-2 text-xs text-zinc-500">{a.label}</span>
            </span>
            <span className="shrink-0 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-100">{a.clicks}</span> kliknięć
              {showUsers ? ` · ${a.users} os.` : ''}
            </span>
          </div>
          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-violet-500"
              style={{ width: `${Math.max(2, (a.clicks / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}
