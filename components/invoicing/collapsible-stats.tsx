'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { BarChart3, ChevronDown } from 'lucide-react'

/**
 * Zwijana sekcja statystyk nad listą faktur. Stan (zwinięta/rozwinięta) zapamiętany
 * w przeglądarce osobno dla każdej listy; zwinięta pokazuje jednolinijkowe podsumowanie.
 */
export function CollapsibleStats({ storageKey, summary, children }: { storageKey: string; summary: ReactNode; children: ReactNode }) {
  const key = `stats-collapsed:${storageKey}`
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(key) === '1')
    } catch {}
  }, [key])
  const toggle = () =>
    setCollapsed(c => {
      try {
        localStorage.setItem(key, c ? '0' : '1')
      } catch {}
      return !c
    })
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        className="flex w-full items-center gap-2 rounded-md text-left text-sm text-muted-foreground hover:text-foreground"
      >
        <BarChart3 className="h-4 w-4 shrink-0" />
        <span className="font-medium text-foreground">Statystyki</span>
        {collapsed && <span className="min-w-0 truncate">· {summary}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1 text-xs">
          {collapsed ? 'Pokaż' : 'Zwiń'}
          <ChevronDown className={`h-4 w-4 transition-transform ${collapsed ? '' : 'rotate-180'}`} />
        </span>
      </button>
      {!collapsed && children}
    </div>
  )
}
