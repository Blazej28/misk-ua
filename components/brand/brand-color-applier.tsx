'use client'

import { useEffect } from 'react'
import { useApp } from '@/lib/context'
import { applyBrandColor, BRAND_EVENT, normalizeHex } from '@/lib/brand-color'

const cacheKey = (id: string) => `miska-brand:${id}`

/** Wczytuje kolor tej osoby (własny, a gdy go nie ma – firmy) i podmienia kolor przewodni programu. Po wyjściu z panelu wraca standard. */
export function BrandColorApplier() {
  const { activeCompany } = useApp()
  const id = activeCompany?.id ?? null

  useEffect(() => {
    if (!id) return applyBrandColor(null)
    let alive = true
    // Najpierw kolor z pamięci sesji (bez mignięcia), potem aktualny z serwera
    try {
      applyBrandColor(sessionStorage.getItem(cacheKey(id)))
    } catch {
      /* brak pamięci */
    }
    const load = () =>
      fetch(`/api/company-brand?companyId=${encodeURIComponent(id)}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!alive || !d) return
          const c = normalizeHex(d.color)
          applyBrandColor(c)
          try {
            if (c) sessionStorage.setItem(cacheKey(id), c)
            else sessionStorage.removeItem(cacheKey(id))
          } catch {
            /* nic */
          }
        })
        .catch(() => {})
    void load()
    const onChange = (e: Event) => {
      if ((e as CustomEvent<{ companyId: string }>).detail?.companyId === id) void load()
    }
    window.addEventListener(BRAND_EVENT, onChange)
    return () => {
      alive = false
      window.removeEventListener(BRAND_EVENT, onChange)
    }
  }, [id])

  useEffect(() => () => applyBrandColor(null), [])
  return null
}
