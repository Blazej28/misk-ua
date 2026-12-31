import { describe, expect, it } from 'vitest'
import { normalizeText } from '@/lib/whatsapp/router'
import {
  assessVoice,
  detectVoiceIntent,
  findAmounts,
  findSensitive,
  parseConfirmationReply,
  parseProjectCost,
} from '@/lib/voice/voice-core'
import { VOICE_LOCALE as L } from '@/lib/voice/voice-locale'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { hasMessagePrefix } from '@/lib/whatsapp/actions/message'

const intent = (t: string, tax = false) =>
  detectVoiceIntent(normalizeText(t), L, { accountant: hasMessagePrefix(normalizeText(t)), invoice: false, tax })
const sensitive = (t: string) => findSensitive(t, normalizeText(t), L)

describe('голосові повідомлення – наміри (UA)', () => {
  it('rozpoznaje polecenia po ukraińsku', () => {
    expect(intent('Виставити рахунок для ТОВ Сонце на 12 000 грн')).toBe('invoice')
    expect(intent('Додай витрату 450 грн до проєкту Ремонт за фарбу')).toBe('project_cost')
    expect(intent('Підготуй договір підряду')).toBe('contract')
    expect(intent('Добрий день, запитай бухгалтера, чи можу я списати ноутбук')).toBe('accountant')
    expect(intent('Скільки ПДВ до сплати', true)).toBe('tax')
  })
  it('prefiks „запитай бухгалтера” bierze akcja przekazania księgowej', () => {
    expect(hasMessagePrefix(normalizeText('Запитай бухгалтера, чи можу я'))).toBe(true)
    expect(hasMessagePrefix(normalizeText('передай бухгалтеру'))).toBe(true)
  })
  it('prośba o rachunek po ukraińsku włącza szkic faktury MiSKI', () => {
    expect(isInvoiceRequest('виставити рахунок для тов сонце на 1000 грн')).toBe(true)
    expect(isInvoiceRequest('скільки рахунків я виставив')).toBe(false)
  })
})

describe('дані для підтвердження', () => {
  it('суми, коди, контрагент', () => {
    expect(findAmounts(normalizeText('на 12 000,50 грн'), L).map(a => a.value)).toEqual([12000.5])
    const f = sensitive('Виставити рахунок для Сонце Агро ЄДРПОУ 12345678 на 500 грн')
    const k = f.map(x => `${x.label}:${x.value}`)
    expect(k).toContain('ЄДРПОУ:12345678')
    expect(k).toContain('Контрагент:Сонце Агро')
    expect(
      assessVoice({ intent: 'invoice', findings: f, companiesCount: 1, companyNamed: true }).needsConfirmation,
    ).toBe(true)
  })
  it('ТАК / НІ / номер компанії', () => {
    expect(parseConfirmationReply(normalizeText('Так'), L, 2)).toEqual({ kind: 'yes' })
    expect(parseConfirmationReply(normalizeText('ні'), L, 2)).toEqual({ kind: 'no' })
    expect(parseConfirmationReply(normalizeText('Скасуй'), L, 2)).toEqual({ kind: 'no' })
    expect(parseConfirmationReply(normalizeText('2'), L, 2)).toEqual({ kind: 'company', index: 1 })
    expect(parseConfirmationReply(normalizeText('такий'), L, 2)).toBeNull()
  })
  it('витрата до проєкту', () => {
    const t = 'Додай витрату 450 грн до проєкту Ремонт за фарбу'
    expect(parseProjectCost(t, normalizeText(t), L)).toEqual({ amount: 450, title: 'фарбу' })
  })
})
