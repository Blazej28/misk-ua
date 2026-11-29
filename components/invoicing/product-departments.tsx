'use client'

import { useCallback, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { api } from './api'
import { ALL_DEPARTMENTS, departmentCounts, type ProductDepartment } from '@/lib/invoicing/product-departments'

type DepartmentsResponse = {
  departments: ProductDepartment[]
  can_manage: boolean
}

// Jedno pobranie na firmę, nawet gdy na stronie jest kilka list wyboru z cennika
const cache = new Map<string, Promise<DepartmentsResponse>>()

/** Działy cennika firmy (pusta lista = firma nie używa działów, filtr się nie pokazuje). */
export function useProductDepartments(companyId: string | null | undefined) {
  const [data, setData] = useState<DepartmentsResponse>({
    departments: [],
    can_manage: false,
  })
  const reload = useCallback(async () => {
    if (!companyId) return
    cache.delete(companyId)
    const p = api<DepartmentsResponse>(`/api/invoicing/product-departments?company_id=${companyId}`)
    cache.set(companyId, p)
    setData(await p.catch(() => ({ departments: [], can_manage: false })))
  }, [companyId])
  useEffect(() => {
    if (!companyId) return
    let alive = true
    let p = cache.get(companyId)
    if (!p) {
      p = api<DepartmentsResponse>(`/api/invoicing/product-departments?company_id=${companyId}`)
      cache.set(companyId, p)
      p.catch(() => cache.delete(companyId))
    }
    p.then(r => alive && setData(r)).catch(() => alive && setData({ departments: [], can_manage: false }))
    return () => {
      alive = false
    }
  }, [companyId])
  const setDepartments = (d: ProductDepartment[]) => {
    const next = { ...data, departments: d }
    if (companyId) cache.set(companyId, Promise.resolve(next))
    setData(next)
  }
  return {
    departments: data.departments,
    canManage: data.can_manage,
    reload,
    setDepartments,
  }
}

const STORAGE_KEY = 'catalog-department'

/** Ostatnio wybrany dział (zapamiętany u danej osoby w przeglądarce). */
export function useRememberedDepartment(departments: ProductDepartment[]) {
  const [selected, setSelected] = useState<string>(ALL_DEPARTMENTS)
  useEffect(() => {
    try {
      const v = localStorage.getItem(STORAGE_KEY)
      if (v && departments.some(d => d.id === v)) setSelected(v)
    } catch {
      /* brak dostępu do pamięci przeglądarki: zaczynamy od „Wszystko” */
    }
  }, [departments])
  const choose = (v: string) => {
    setSelected(v)
    try {
      localStorage.setItem(STORAGE_KEY, v)
    } catch {
      /* jw. */
    }
  }
  return [departments.some(d => d.id === selected) ? selected : ALL_DEPARTMENTS, choose] as const
}

/** Rząd przycisków: Wszystko · Sucha zabudowa (51) · Glazura (13) · … (na telefonie przewijany w poziomie). */
export function DepartmentChips({
  departments,
  products,
  value,
  onChange,
  className,
}: {
  departments: ProductDepartment[]
  products: { department_id?: string | null }[]
  value: string
  onChange: (v: string) => void
  className?: string
}) {
  if (!departments.length) return null
  const counts = departmentCounts(products, departments)
  const chip = (id: string, label: string, n: number) => (
    <button
      key={id}
      type="button"
      onClick={() => onChange(id)}
      aria-pressed={value === id}
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition-colors',
        value === id ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary/40 hover:bg-hover',
      )}
    >
      {label} <span className="opacity-70">({n})</span>
    </button>
  )
  return (
    <div className={cn('flex gap-1.5 overflow-x-auto', className)} role="group" aria-label="Dział cennika">
      {chip(ALL_DEPARTMENTS, 'Wszystko', products.length)}
      {departments.filter(d => !d.is_fallback || counts.get(d.id)).map(d => chip(d.id, d.name, counts.get(d.id) ?? 0))}
    </div>
  )
}
