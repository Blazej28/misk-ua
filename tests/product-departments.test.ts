import { describe, expect, it } from 'vitest'
import {
  ALL_DEPARTMENTS,
  cleanDepartmentName,
  departmentCounts,
  departmentOf,
  inDepartment,
  parseDepartmentAnswer,
  sortDepartments,
  type ProductDepartment,
} from '@/lib/invoicing/product-departments'

const deps: ProductDepartment[] = [
  { id: 'inne', name: 'Inne', sort: 99, is_fallback: true },
  { id: 'gk', name: 'Sucha zabudowa', sort: 1, is_fallback: false },
  { id: 'gl', name: 'Glazura', sort: 2, is_fallback: false },
]
const products = [
  { id: 'a', department_id: 'gk' },
  { id: 'b', department_id: 'gl' },
  { id: 'c', department_id: null },
  { id: 'd', department_id: 'usuniety' },
  { id: 'e', department_id: 'gk' },
]

describe('działy cennika', () => {
  it('sortuje działy, „Inne” na końcu', () => {
    expect(sortDepartments(deps).map(d => d.id)).toEqual(['gk', 'gl', 'inne'])
  })
  it('pozycja bez działu lub z usuniętym działem należy do „Inne”', () => {
    expect(departmentOf({ department_id: null }, deps)).toBe('inne')
    expect(departmentOf({ department_id: 'usuniety' }, deps)).toBe('inne')
    expect(departmentOf({ department_id: 'gl' }, deps)).toBe('gl')
  })
  it('filtruje po dziale, „Wszystko” pokazuje całość', () => {
    expect(inDepartment(products, deps, ALL_DEPARTMENTS)).toHaveLength(5)
    expect(inDepartment(products, deps, 'gk').map(p => p.id)).toEqual(['a', 'e'])
    expect(inDepartment(products, deps, 'inne').map(p => p.id)).toEqual(['c', 'd'])
    expect(inDepartment(products, [], 'gk')).toHaveLength(5)
  })
  it('liczy pozycje w działach', () => {
    const c = departmentCounts(products, deps)
    expect(c.get('gk')).toBe(2)
    expect(c.get('inne')).toBe(2)
  })
  it('przyjmuje z odpowiedzi AI tylko istniejące działy', () => {
    const r = parseDepartmentAnswer(
      '```json\n[{"i":1,"department":"glazura"},{"i":2,"department":"Elewacje"},{"i":3,"department":null}]\n```',
      deps,
    )
    expect([...r.entries()]).toEqual([[1, 'Glazura']])
    expect(parseDepartmentAnswer('nie wiem', deps).size).toBe(0)
  })
  it('czyści nazwę działu', () => {
    expect(cleanDepartmentName('  Sucha   zabudowa ')).toBe('Sucha zabudowa')
    expect(cleanDepartmentName('   ')).toBeNull()
    expect(cleanDepartmentName(5)).toBeNull()
  })
})
