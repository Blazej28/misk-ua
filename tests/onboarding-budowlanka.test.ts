import { describe, expect, it } from 'vitest'
import { detectIndustry, isSoloCompany, ruleProposal } from '@/lib/onboarding/rules'

const on = (p: ReturnType<typeof ruleProposal>) => p.modules.filter(m => m.on).map(m => m.key)
const BUILD = ['projects', 'site_protocols', 'offers', 'wz_received']

describe('Онбординг будівельної фірми', () => {
  it('КВЕД 41–43 без опису: будівельні модулі, ярлик на акти приймання, без „Час роботи” у майбутніх', () => {
    const p = ruleProposal('', '41.20')
    expect(on(p)).toEqual(expect.arrayContaining([...BUILD, 'site_workers']))
    expect(p.shortcuts.map(s => s?.href)).toContain('/invoices/protokoly-robot')
    expect(p.features.map(f => f.id)).toContain('budzet')
    expect((p.upcoming ?? []).map(u => u.key)).not.toContain('job_time')
  })

  it('опис з транспортом або товаром не забирає будівельних модулів', () => {
    const t = ruleProposal(
      'Будуємо приватні будинки під ключ. Маємо автопарк бусів, самі перевозимо матеріали, транспорт – велика частина роботи.',
      '41.20',
    )
    expect(on(t)).toEqual(expect.arrayContaining(BUILD))
    const h = ruleProposal('Невеликий магазин плитки, продаємо товар на prom.ua, залишки товару в Excel.', '43.33')
    expect(on(h)).toEqual(expect.arrayContaining([...BUILD, 'warehouse']))
  })

  it('розпізнає будівельні слова без коду', () => {
    for (const d of [
      'Утеплення будинків і покрівельні роботи',
      'Монтуємо сонячні панелі та теплові насоси',
      'Укладаємо бруківку і ставимо паркани',
    ])
      expect(detectIndustry(d, null)).toBe('budownictwo')
  })

  it('одноосібна фірма: без кадрів, працівників на об’єктах і гарантійних утримань', () => {
    expect(isSoloCompany('Я сам, роблю ремонт ванних кімнат, без працівників.')).toBe(true)
    const p = ruleProposal('Працюю сам, роблю ремонт ванних кімнат.', '43.33')
    for (const k of ['hr', 'site_workers', 'retention']) expect(on(p)).not.toContain(k)
    expect(on(p)).toEqual(expect.arrayContaining(BUILD))
    expect(on(ruleProposal('Працюю сам, інвестор утримує частину оплати.', '43.33'))).toContain('retention')
  })
})
