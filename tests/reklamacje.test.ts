import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { deadlineText, defaultRespondBy, liabilityEnd, replyParagraphs, responseDeadline } from '@/lib/complaints/core'
import { moduleForPath } from '@/lib/modules'

describe('gwarancje i reklamacje', () => {
  it('termin odpowiedzi: 14 dni od otrzymania, liczy się data odpowiedzi', () => {
    expect(defaultRespondBy('2026-12-23')).toBe('2027-01-06')
    const c = { respond_by: '2027-01-06', answered_on: null, status: 'new' as const }
    expect(responseDeadline(c, '2026-12-23')).toEqual({ state: 'ok', daysLeft: 14 })
    expect(responseDeadline(c, '2027-01-03').state).toBe('soon')
    expect(deadlineText(responseDeadline(c, '2027-01-06'), 'consumer')).toBe('ostatni dzień na odpowiedź')
    expect(deadlineText(responseDeadline(c, '2027-01-07'), 'consumer')).toBe('termin minął')
    expect(deadlineText(responseDeadline(c, '2027-01-07'), 'guarantee')).toBe('termin minął')
    // Samo „Uznana” bez wysłanej odpowiedzi nie zatrzymuje terminu
    expect(responseDeadline({ ...c, status: 'accepted' }, '2027-01-05').state).toBe('soon')
    expect(responseDeadline({ ...c, answered_on: '2027-01-06' }, '2027-02-01').state).toBe('answered')
    expect(responseDeadline({ ...c, answered_on: '2027-01-07' }, '2027-02-01').state).toBe('answered_late')
  })
  it('dwa lata odpowiedzialności, także od 29 lutego', () => {
    expect(liabilityEnd('2026-12-23')).toBe('2028-12-23')
    expect(liabilityEnd('2024-02-29')).toBe('2026-02-28')
    expect(liabilityEnd(null)).toBeNull()
  })
  it('pismo z odpowiedzią dopiero po decyzji', () => {
    const c = {
      status: 'review' as const,
      basis: 'consumer' as const,
      number: 'RK/1/2026',
      received_on: '2026-12-23',
      product: 'Ekspres',
      demand: 'refund' as const,
      resolution: 'refund' as const,
      amount: 1499.9,
      decision_note: 'Wada fabryczna.',
    }
    expect(replyParagraphs(c)).toBeNull()
    expect(replyParagraphs({ ...c, status: 'accepted' })).toEqual([
      'Щодо рекламації RK/1/2026 від 23.12.2026, товар: Ekspres.',
      'Повідомляємо, що ми визнаємо рекламацію.',
      'Повернемо сплачену ціну 1 499,90 грн протягом 7 днів після повернення товару.',
      'Обґрунтування: Wada fabryczna.',
    ])
    expect(replyParagraphs({ ...c, status: 'rejected' })?.join(' ')).not.toContain('Повернемо')
  })
  it('moduł po adresie', () => expect(moduleForPath('/reklamacje/x')).toBe('complaints'))
})

// Baza odrzuca powiadomienie, którego rodzaju nie ma na liście, a kod tylko to loguje: tak przez miesiące
// nie dochodziły przypomnienia o przeglądach aut i wizytach.
it('każdy rodzaj powiadomienia z kodu jest na liście w bazie', () => {
  const root = path.join(__dirname, '..')
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap(n => {
      const p = path.join(dir, n)
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []
    })
  const used = new Set<string>()
  for (const f of [...files(path.join(root, 'lib')), ...files(path.join(root, 'app/api'))]) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/from\('client_notifications'\)\s*\.insert\(/g)) {
      const type = src.slice(m.index, m.index! + 900).match(/\btype: '([a-z_]+)'/)
      if (type) used.add(type[1])
    }
  }
  const latest = readdirSync(path.join(root, 'scripts'))
    .filter(n => !n.includes('ROLLBACK') && n.endsWith('.sql'))
    .sort()
    .filter(n =>
      readFileSync(path.join(root, 'scripts', n), 'utf8').includes('ADD CONSTRAINT client_notifications_type_check'),
    )
    .pop()!
  const sql = readFileSync(path.join(root, 'scripts', latest), 'utf8')
  const list = sql.slice(sql.indexOf('ADD CONSTRAINT client_notifications_type_check')).split(';')[0]
  expect(used.size).toBeGreaterThan(10)
  expect([...used].filter(t => !list.includes(`'${t}'`))).toEqual([])
})
