import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { APP_GUIDE_BLOCK, buildSystemPrompt, miskaSystem } from '@/lib/si-msk/scope'
import { APP_GUIDE } from '@/lib/si-msk/app-guide'
import { profileLines } from '@/lib/si-msk/books'

describe('SI MSK: wiedza o aplikacji i dane księgowe', () => {
  it('przewodnik po aplikacji jest w prompcie każdej roli, poza blokiem danych firmy', () => {
    const p = buildSystemPrompt({
      companyName: 'X',
      role: 'hr',
      isSuperAdmin: false,
      sections: ['hr', 'messages'],
      dataBlock: 'D',
      today: '2026-11-24',
    })
    // opis aplikacji jest osobnym, pierwszym blokiem system (wspólny cache dla wszystkich), dane firmy po nim
    expect(p).not.toContain(APP_GUIDE.slice(0, 200))
    const sys = miskaSystem(p)
    expect(sys[0].content).toBe(APP_GUIDE_BLOCK)
    expect(sys[0].content).toContain('<wiedza_o_aplikacji>')
    expect(sys[0].providerOptions?.anthropic).toEqual({ cacheControl: { type: 'ephemeral', ttl: '5m' } })
    expect(sys[1].content).toContain('<dane_firmy>')
    for (const s of [
      '/ksiegowosc/rozrachunki',
      '/ksiegowosc/sprawozdania',
      '/kalendarz',
      '/invoices/vat',
      '/ksiegi/srodki-trwale',
    ])
      expect(APP_GUIDE).toContain(s)
  })

  it('przewodnik wymienia każdą pozycję menu księgowości z paska bocznego', () => {
    const sidebar = readFileSync('components/nav/use-nav-model.tsx', 'utf8')
    const hrefs = [
      ...sidebar.matchAll(/href: '(\/(?:ksiegi|ksiegowosc|pit-roczne|kalendarz|hr\/deklaracje|invoices\/vat)[^']*)'/g),
    ]
      .map(m => m[1])
      .filter(h => !isPlOnlyPath(h))
    expect(hrefs.length).toBeGreaterThan(5)
    for (const h of hrefs) expect(APP_GUIDE).toContain(`(${h}`)
  })

  it('profil podatkowy opisuje formę słowami', () => {
    const l = profileLines({
      tax_form: 'liniowy',
      legal_form: 'spolka_zoo',
      vat_payer: true,
      accounting_records: 'pelna_ksiegowosc',
    }).join('\n')
    expect(l).toContain('liniowy 19%')
    expect(l).toContain('spółka z o.o.')
    expect(l).toContain('pełna księgowość')
  })

  it('dane księgowe dla SI są tylko w sekcji finansów i bez danych osobowych', () => {
    const ctx = readFileSync('lib/si-msk/context.ts', 'utf8')
    const block = ctx.slice(
      ctx.indexOf("const books = await import('./books')") - 200,
      ctx.indexOf("const books = await import('./books')"),
    )
    expect(block).toContain("sections.includes('taxes')")
    const books = readFileSync('lib/si-msk/books.ts', 'utf8')
    expect(books).not.toMatch(/salary|pesel|first_name|last_name|payroll_entries/i)
  })
})
