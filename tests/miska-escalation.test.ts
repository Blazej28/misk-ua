import { describe, expect, it } from 'vitest'
import { adminHint, adminReplyText, shouldEscalate, withAdminHint } from '@/lib/si-msk/escalation-core'
import { ACCOUNTANT_HINT } from '@/lib/si-msk/scope'
import { readFileSync } from 'node:fs'

describe('pytania do administracji', () => {
  it('przekazuje „nie wiem” i brak danych, ale nie błędy ani zwykłe odpowiedzi', () => {
    expect(shouldEscalate('unknown')).toBe(true)
    expect(shouldEscalate('no_data')).toBe(true)
    expect(shouldEscalate('error')).toBe(false)
    expect(shouldEscalate(null)).toBe(false)
  })
  it('zamiast odesłania do księgowej informuje, że odpowie administracja', () => {
    const t = withAdminHint(`Nie wiem, jak to ustawić.\n\n${ACCOUNTANT_HINT}`, 'whatsapp')
    expect(t).not.toContain(ACCOUNTANT_HINT)
    expect(t.endsWith(adminHint('whatsapp'))).toBe(true)
    expect(t).toContain('Dziękujemy za zgłoszone uwagi')
    expect(withAdminHint('Nie wiem.', 'app')).toContain('powiadomieniach')
  })
  it('odpowiedź dla użytkownika przypomina pytanie', () => {
    const t = adminReplyText('Jak dodać pracownika?', 'Kadry → Pracownicy → Dodaj.')
    expect(t).toContain('„Jak dodać pracownika?”')
    expect(t.endsWith('Kadry → Pracownicy → Dodaj.')).toBe(true)
  })
  it('panel: tylko superadmin, odpowiedź wraca do użytkownika, usuwanie po id', () => {
    const src = readFileSync('app/api/nimda/si-msk/route.ts', 'utf8')
    expect(src.match(/requireSuperAdminUser\(\)/g)?.length).toBe(4)
    expect(src).toContain('deliverAdminReply(row, reply)')
    expect(src).toContain("export async function DELETE")
  })
})
