import { describe, expect, it } from 'vitest'
import {
  escalationTarget,
  isHiddenTopic,
  learningStats,
  parseMiskaMarkers,
  proposalVerdict,
  shouldAddAiNotice,
  WHATSAPP_MARKERS_NOTE,
} from '@/lib/si-msk/accountant-core'
import { reviewAnswer, UNKNOWN_MARKER } from '@/lib/si-msk/scope'
import { contactPhone, waitsForTopic } from '@/lib/ai-center/sync'

describe('parseMiskaMarkers', () => {
  it('wyciąga temat i usuwa znacznik', () => {
    const r = parseMiskaMarkers('Fakturę wystawisz w Faktury → Nowa faktura. [[TEMAT:program]]')
    expect(r.topic).toBe('program')
    expect(r.text).toBe('Fakturę wystawisz w Faktury → Nowa faktura.')
    expect(r.proposal).toBeNull()
  })

  it('propozycja dla księgowej nie trafia do klienta, znacznik „nie wiem” zostaje', () => {
    const raw = `Nie wiem, czy ten wydatek można odliczyć. ${UNKNOWN_MARKER}\n[[PROPOZYCJA]]\nTak, jako koszt firmowy, jeśli faktura jest na firmę.\n[[TEMAT:ksiegowa]]`
    const r = parseMiskaMarkers(raw)
    expect(r.topic).toBe('ksiegowa')
    expect(r.proposal).toBe('Tak, jako koszt firmowy, jeśli faktura jest na firmę.')
    expect(r.text).not.toContain('koszt firmowy')
    expect(reviewAnswer(r.text).flag).toBe('unknown')
  })

  it('znacznik „nie wiem” za propozycją też działa', () => {
    const r = parseMiskaMarkers(`Sprawdzę to. [[PROPOZYCJA]] Termin to 20. dnia. ${UNKNOWN_MARKER} [[TEMAT:ksiegowa]]`)
    expect(r.proposal).toBe('Termin to 20. dnia.')
    expect(r.text).toContain(UNKNOWN_MARKER)
  })

  it('rozpoznaje późną ocenę', () => {
    expect(parseMiskaMarkers('Przepraszam za pomyłkę. [[OCENA:zla]] [[TEMAT:ksiegowa]]').verdict).toBe('zla')
    expect(parseMiskaMarkers('Cieszę się. [[OCENA:dobra]] [[TEMAT:inne]]').verdict).toBe('dobra')
    expect(parseMiskaMarkers('Zwykła odpowiedź').verdict).toBeNull()
  })

  it('ignoruje nieznany temat', () => {
    expect(parseMiskaMarkers('x [[TEMAT:kosmos]]').topic).toBeNull()
  })
})

describe('escalationTarget', () => {
  it('pytanie do księgowej idzie do księgowej, gdy firma ją ma', () => {
    expect(escalationTarget(true, 'ksiegowa', true)).toBe('accountant')
    expect(escalationTarget(true, 'ksiegowa', false)).toBe('admin')
  })
  it('obsługa programu do administracji, pogaduszki i nieprzyzwoite do nikogo', () => {
    expect(escalationTarget(true, 'program', true)).toBe('admin')
    expect(escalationTarget(true, null, true)).toBe('admin')
    expect(escalationTarget(true, 'inne', true)).toBe('none')
    expect(escalationTarget(true, 'nieodpowiednie', true)).toBe('none')
    expect(escalationTarget(false, 'ksiegowa', true)).toBe('none')
  })
})

describe('widoczność dla księgowej', () => {
  it('ukrywa program, inne i nieodpowiednie', () => {
    expect(isHiddenTopic('program')).toBe(true)
    expect(isHiddenTopic('inne')).toBe(true)
    expect(isHiddenTopic('nieodpowiednie')).toBe(true)
    expect(isHiddenTopic('ksiegowa')).toBe(false)
    expect(isHiddenTopic(null)).toBe(false)
  })
  it('świeży tekst bez tematu czeka na MiSKę, plik nie', () => {
    const now = Date.parse('2026-12-03T20:00:00Z')
    const fresh = { topic: null, created_at: '2026-12-03T19:59:00Z', body: 'Gdzie jest faktura?', num_media: 0 }
    expect(waitsForTopic(fresh, now)).toBe(true)
    expect(waitsForTopic({ ...fresh, created_at: '2026-12-03T19:50:00Z' }, now)).toBe(false)
    expect(waitsForTopic({ ...fresh, topic: 'program' }, now)).toBe(false)
    expect(waitsForTopic({ ...fresh, num_media: 1 }, now)).toBe(false)
  })
  it('numer rozmowy z kierunku wiadomości', () => {
    expect(contactPhone({ direction: 'incoming', from_number: 'whatsapp:+48500', to_number: 'whatsapp:+48111' })).toBe(
      'whatsapp:+48500',
    )
    expect(contactPhone({ direction: 'outgoing', from_number: 'whatsapp:+48111', to_number: 'whatsapp:+48500' })).toBe(
      'whatsapp:+48500',
    )
    expect(contactPhone({ direction: 'outgoing', from_number: null, to_number: '+48500' })).toBeNull()
  })
})

describe('przypomnienie „jestem AI”', () => {
  const now = new Date('2026-12-03T12:00:00Z')
  it('raz na 7 dni', () => {
    expect(shouldAddAiNotice(null, now)).toBe(true)
    expect(shouldAddAiNotice('2026-12-01T12:00:00Z', now)).toBe(false)
    expect(shouldAddAiNotice('2026-11-25T12:00:00Z', now)).toBe(true)
  })
})

describe('proposalVerdict', () => {
  it('bez zmian / poprawiona / błędna', () => {
    expect(proposalVerdict('Termin to 20.', ' Termin  to 20. ', false)).toBe('accepted')
    expect(proposalVerdict('Termin to 20.', 'Termin to 25.', false)).toBe('edited')
    expect(proposalVerdict('Termin to 20.', 'Termin to 25.', true)).toBe('rejected')
    expect(proposalVerdict(null, 'cokolwiek', true)).toBeNull()
  })
})

describe('learningStats', () => {
  it('liczy odpowiedziane, przekazane, oceny propozycji i późne zgłoszenia', () => {
    const base = { flagged: false, flag_reason: null, rating: null, escalated_at: null, admin_replied_at: null }
    const s = learningStats([
      { ...base, topic: 'program' },
      {
        ...base,
        flagged: true,
        flag_reason: 'unknown',
        topic: 'ksiegowa',
        forwarded_at: 'x',
        accountant_replied_at: 'y',
        proposal_verdict: 'edited',
      },
      { ...base, flagged: true, flag_reason: 'unknown', topic: 'ksiegowa', forwarded_at: 'x' },
      { ...base, flagged: true, flag_reason: 'unknown', topic: 'program', escalated_at: 'x' },
      { ...base, rating: -1, rating_source: 'whatsapp_late', topic: 'ksiegowa' },
    ])
    expect(s.answered).toBe(2)
    expect(s.unanswered).toBe(2)
    expect(s.forwarded_accountant).toBe(2)
    expect(s.accountant_open).toBe(1)
    expect(s.forwarded_admin).toBe(1)
    expect(s.proposal_edited).toBe(1)
    expect(s.late_down).toBe(1)
    expect(s.by_topic.ksiegowa).toBe(3)
  })
})

it('instrukcja MiSKi opisuje wszystkie znaczniki', () => {
  for (const m of [
    '[[TEMAT:ksiegowa]]',
    '[[TEMAT:program]]',
    '[[TEMAT:inne]]',
    '[[TEMAT:nieodpowiednie]]',
    '[[PROPOZYCJA]]',
    '[[OCENA:zla]]',
  ]) {
    expect(WHATSAPP_MARKERS_NOTE).toContain(m)
  }
})
