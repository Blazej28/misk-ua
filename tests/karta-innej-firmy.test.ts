import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { forgetLeftDocument, isLeavingDocument, leaveDocument, openDocument } from '@/lib/left-document'

// Po zmianie firmy w nagłówku karta dokumentu poprzedniej firmy (projekt, faktura, pracownik…) musi się zamknąć.
// Każdy ekran panelu z [id] w adresie używa useFollowCompany albo jest na liście wyjątków z powodem.

const ROOT = path.join(__dirname, '..', 'app', '(dashboard)')
const EXCEPTIONS: Record<string, string> = {
  'ai-center/[conversationId]': 'rozmowy obsługi, nie dane jednej wybranej firmy',
  'client/vehicles/[id]': 'własny powrót do listy aut po zmianie firmy',
  'companies/[id]': 'karta klienta biura otwierana z listy firm, bez zmiany firmy',
  'documents/[id]': 'tylko przekierowanie',
  'invoices/[id]': 'tylko przekierowanie',
  'invoices/bank/accounts/[id]': 'czyta rachunki wybranej firmy (company_id w zapytaniu)',
  'invoices/contractors/[id]': 'czyta kontrahentów wybranej firmy (company_id w zapytaniu)',
  'invoices/offers/[id]': 'useFollowCompany w edytorze (components/invoicing/offer-editor.tsx)',
  'invoices/warehouse/remanent/[id]': 'czyta spis wybranej firmy (company_id w zapytaniu)',
  'invoices/wz/[id]': 'ten sam edytor co oferta',
  'invoices/wz/[id]/druk': 'ten sam wydruk co oferta',
}

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = path.join(dir, n)
    if (statSync(p).isDirectory()) return pages(p)
    return n === 'page.tsx' && p.includes('[') ? [path.relative(ROOT, dir).split(path.sep).join('/')] : []
  })
}
const uses = (file: string) => {
  const src = readFileSync(file, 'utf8')
  return /useFollowCompany\(/.test(src) && /if \(mismatch\)/.test(src)
}

describe('karta dokumentu po zmianie firmy', () => {
  const all = pages(ROOT)
  it('każda karta z [id] zamyka się po zmianie firmy', () => {
    expect(all.length).toBeGreaterThan(20)
    expect(all.filter(p => !EXCEPTIONS[p] && !uses(path.join(ROOT, p, 'page.tsx')))).toEqual([])
    expect(uses(path.join(__dirname, '../components/invoicing/offer-editor.tsx'))).toBe(true)
  })
  it('lista wyjątków nie zawiera nieistniejących ekranów', () => {
    expect(Object.keys(EXCEPTIONS).filter(p => !all.includes(p))).toEqual([])
  })
  it('karta zamontowana ponownie w trakcie zmiany firmy nie cofa wyboru, a po wyjściu z adresu znów działa', () => {
    leaveDocument('/invoices/projects/p1', 'alfa')
    forgetLeftDocument('/invoices/projects/p1')
    expect(isLeavingDocument('/invoices/projects/p1', 'alfa')).toBe(true)
    expect(isLeavingDocument('/invoices/projects/p2', 'alfa')).toBe(false)
    expect(isLeavingDocument('/invoices/projects/p1', 'beta')).toBe(false)
    forgetLeftDocument('/invoices')
    expect(isLeavingDocument('/invoices/projects/p1', 'alfa')).toBe(false)
  })
  it('sama zmiana firmy przy otwartej karcie wystarcza: bramka modułów może schować stronę, zanim karta zgłosi wyjście', () => {
    openDocument('/invoices/projects/p1', 'alfa')
    forgetLeftDocument('/invoices/projects/p1')
    expect(isLeavingDocument('/invoices/projects/p1', 'alfa')).toBe(true)
    forgetLeftDocument('/invoices?tab=projects')
    expect(isLeavingDocument('/invoices/projects/p1', 'alfa')).toBe(false)
    // Hak zapisuje otwartą kartę przy każdym renderze we właściwej firmie, nie dopiero przy wyjściu
    const hook = readFileSync(path.join(__dirname, '../lib/use-follow-company.ts'), 'utf8')
    expect(hook).toMatch(/now === companyId\) openDocument\(window\.location\.pathname, companyId\)/)
  })
})
