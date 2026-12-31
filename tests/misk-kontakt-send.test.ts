import { describe, expect, it } from 'vitest'
import { buildMiskContactEmail, MISK_CONTACT_ADDRESS } from '@/lib/mail/misk-kontakt-send'

describe('Nowa wiadomość z kontakt@ (firma MiSK)', () => {
  it('buduje mail z kontakt@ i odpowiedzią na kontakt@', () => {
    const r = buildMiskContactEmail({
      to: 'Biuro <Biuro@Firma.pl>, x@y.pl, ',
      subject: 'Zaproszenie\n',
      text: 'Dzień dobry\n\nhttps://pl.misk.work',
    })
    expect('message' in r).toBe(true)
    if (!('message' in r)) return
    expect(r.message.from).toContain(`<${MISK_CONTACT_ADDRESS}>`)
    expect(r.message.replyTo).toBe(MISK_CONTACT_ADDRESS)
    expect(r.message.to).toEqual(['biuro@firma.pl', 'x@y.pl'])
    expect(r.message.subject).toBe('Zaproszenie')
    expect(r.message.html).toContain('<a href="https://pl.misk.work" style=')
    expect(r.message.html).toContain('Otwórz pl.misk.work')
  })
  it('odrzuca zły adres, pusty temat i za dużo odbiorców', () => {
    expect(buildMiskContactEmail({ to: 'zly', subject: 'Temat', text: 'Treść' })).toHaveProperty('error')
    expect(buildMiskContactEmail({ to: 'a@b.pl', subject: ' ', text: 'Treść' })).toHaveProperty('error')
    const many = Array.from({ length: 11 }, (_, i) => `a${i}@b.pl`).join(',')
    expect(buildMiskContactEmail({ to: many, subject: 'Temat', text: 'Treść' })).toHaveProperty('error')
  })
})

describe('Nowa wiadomość z kontakt@ – pogrubienia', () => {
  it('**tekst** jest pogrubiony w HTML, a w wersji tekstowej bez gwiazdek', () => {
    const r = buildMiskContactEmail({ to: 'a@b.pl', subject: 'Temat', text: 'Zapraszam do **MiSK** dziś' })
    if (!('message' in r)) throw new Error('brak wiadomości')
    expect(r.message.html).toContain('<strong>MiSK</strong>')
    expect(r.message.text).toBe('Zapraszam do MiSK dziś')
  })
})

describe('Nowa wiadomość z kontakt@ – bez hasła reklamowego', () => {
  it('mail osobisty nie ma hasła „mniej gonienia klientów”', () => {
    const r = buildMiskContactEmail({ to: 'a@b.pl', subject: 'Temat', text: 'Dzień dobry' })
    if (!('message' in r)) throw new Error('brak wiadomości')
    expect(r.message.html.toLowerCase()).not.toContain('mniej gonienia')
  })
})
