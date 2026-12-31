import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  addMonths,
  compareShortfall,
  expectedDeductions,
  expectedTransfer,
  normalizeCosts,
  normalizeLines,
  normalizeTerms,
  retentionDueDates,
} from '@/lib/invoicing/contract-terms'
import { prompt, toReading } from '@/lib/invoicing/contract-ai'
import { limitPdfPages } from '@/lib/pdf/limit-pages'

const terms = normalizeTerms({
  retention_base: 'gross',
  retention_short_percent: '5',
  retention_short_days: 30,
  retention_long_percent: '3,5',
  retention_long_months: 60,
  deductions: [
    { label: 'media', mode: 'percent', value: 0.5, base: 'gross' },
    { label: 'zaplecze', mode: 'amount', value: '300' },
    { label: '', mode: 'percent', value: 1 }, // bez nazwy — odrzucone
    { label: 'zły', mode: 'percent', value: 150 }, // > 100% — odrzucone
  ],
})

describe('warunki umowy', () => {
  it('normalizuje procenty, dni i listę potrąceń', () => {
    expect(terms.retention_long_percent).toBe(3.5)
    expect(terms.deductions).toHaveLength(2)
    expect(terms.deductions[1]).toEqual({ label: 'zaplecze', mode: 'amount', value: 300, base: 'gross' })
  })

  it('terminy zwrotu kaucji liczy od zakończenia projektu', () => {
    expect(retentionDueDates(terms, '2026-11-30')).toEqual({ short: '2026-12-30', long: '2031-11-30' })
    expect(retentionDueDates(terms, null)).toEqual({ short: null, long: null })
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
  })

  it('rozpisuje fakturę 40 000 zł brutto na kaucje i koszty', () => {
    const lines = expectedDeductions(terms, { gross: 40000, net: 32520.33 }, '2026-11-30')
    expect(lines.map(l => [l.kind, l.amount])).toEqual([
      ['retention_short', 2000],
      ['retention_long', 1400],
      ['cost', 200],
      ['cost', 300],
    ])
    expect(lines[0].due_date).toBe('2026-12-30')
    expect(expectedTransfer(40000, lines)).toBe(36100)
  })

  it('potrącenia od netto, gdy tak mówi umowa', () => {
    const t = normalizeTerms({
      retention_base: 'net',
      retention_short_percent: 10,
      deductions: [{ label: 'media', value: 1, base: 'net' }],
    })
    const lines = expectedDeductions(t, { gross: 12300, net: 10000 })
    expect(lines.map(l => l.amount)).toEqual([1000, 100])
  })

  it('porównuje niedopłatę z umową (tolerancja 1 zł)', () => {
    const lines = expectedDeductions(terms, { gross: 40000, net: null })
    expect(compareShortfall(lines, 3900.4).matches).toBe(true)
    const c = compareShortfall(lines, 2000)
    expect(c.matches).toBe(false)
    expect(c.unexplained).toBe(-1900)
  })

  it('linie z formularza: tylko dodatnie kwoty, termin tylko dla kaucji', () => {
    const lines = normalizeLines([
      { kind: 'retention_short', label: 'K', amount: '100,50', due_date: '2027-01-01' },
      { kind: 'cost', label: 'media', amount: 20, due_date: '2027-01-01' },
      { kind: 'cost', label: 'x', amount: 0 },
      { kind: 'hack', amount: 5 },
    ])
    expect(lines).toEqual([
      { kind: 'retention_short', label: 'K', amount: 100.5, due_date: '2027-01-01' },
      { kind: 'cost', label: 'media', amount: 20, due_date: null },
      { kind: 'other', label: 'Inne potrącenie', amount: 5, due_date: null },
    ])
  })

  it('normalizeCosts ignoruje śmieci', () => {
    expect(normalizeCosts('x')).toEqual([])
    expect(normalizeCosts([null, 1, { label: 'ok', value: 2 }])).toEqual([
      { label: 'ok', mode: 'percent', value: 2, base: 'gross' },
    ])
  })
})

describe('odczyt umowy przez AI', () => {
  const base = {
    is_contract: true,
    retention_base: 'gross' as const,
    deductions: [{ label: 'Media', mode: 'percent', value: 0.3, base: 'net' }],
    confidence: 0.9,
  }
  it('pewny odczyt z kaucjami = ok', () => {
    const r = toReading({
      ...base,
      retention_short_percent: 7,
      retention_long_percent: 3,
      retention_long_months: 36,
      counterparty_nip: '527-000-00-00',
    })
    expect(r.ai_status).toBe('ok')
    expect(r.retention_short_percent).toBe(7)
    expect(r.counterparty_nip).toBe('5270000000')
    expect(r.deductions[0].base).toBe('net')
  })
  it('procent spoza zakresu odrzucony, niska pewność = do weryfikacji', () => {
    const r = toReading({ ...base, retention_short_percent: 500, confidence: 0.4 })
    expect(r.retention_short_percent).toBeNull()
    expect(r.ai_status).toBe('to_verify')
  })
  it('CON-01: umowa ucięta do 40 z 50 stron nigdy nie jest „odczytana” i podaje zakres', () => {
    const sure = { ...base, retention_short_percent: 7, confidence: 0.93 }
    const r = toReading(sure, { read: 40, pages: 50 })
    expect(r.ai_status).toBe('to_verify')
    expect(r.ai_note).toContain('Przeczytano strony 1–40 z 50')
    expect(toReading(sure, { read: 40, pages: 40 }).ai_status).toBe('ok')
    const firm = { name: 'Firma', nip: null }
    expect(prompt(firm, { read: 40, pages: 50 })).not.toContain('CAŁĄ')
    expect(prompt(firm, { read: 40, pages: 40 })).toContain('CAŁĄ')
  })
  it.each([
    [39, 39],
    [40, 40],
    [41, 40],
  ])('CON-01: PDF %i stron → do odczytu idzie %i', async (pages, read) => {
    const { PDFDocument } = await import('pdf-lib')
    const pdf = await PDFDocument.create()
    for (let i = 0; i < pages; i++) pdf.addPage()
    const cut = await limitPdfPages(await pdf.save(), 40)
    expect([cut.read, cut.pages]).toEqual([read, pages])
    expect((await PDFDocument.load(cut.bytes)).getPageCount()).toBe(read)
  })
  it('nie-umowa = do weryfikacji', () => {
    expect(toReading({ ...base, is_contract: false }).ai_status).toBe('to_verify')
  })
})

describe('migracja 027', () => {
  const root = path.resolve(__dirname, '..')
  const sql = fs.readFileSync(path.join(root, 'scripts/027-umowy-z-kontrahentami.sql'), 'utf8')
  const rollback = fs.readFileSync(path.join(root, 'scripts/027-umowy-z-kontrahentami-ROLLBACK.sql'), 'utf8')
  it.each(['project_contracts', 'invoice_deductions'])('tworzy %s i usuwa ją w rollbacku', t => {
    expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${t} (`)
    expect(rollback).toContain(`DROP TABLE IF EXISTS public.${t};`)
  })
  it('bez praw dla ról publicznych i bez DROP', () => {
    expect(sql).toContain('REVOKE ALL ON public.%I FROM anon, authenticated')
    expect(sql).not.toMatch(/GRANT [^;]* TO (anon|authenticated)/)
    expect(sql).not.toMatch(/\bDROP\b/)
  })
})
