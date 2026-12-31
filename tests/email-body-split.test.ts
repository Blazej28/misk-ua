import { describe, expect, it } from 'vitest'
import { splitEmailBody } from '@/lib/email/body-split'

describe('podgląd maila – nowa wiadomość bez cytatów i stopki', () => {
  it('odcina stopkę z logo i cytowany mail z Outlooka', () => {
    const body = [
      'W załączniku przychody za listopad.',
      '',
      '[Obraz]',
      'Andrzej Demchuk',
      'tel: 733 987 008',
      'FACHOWCY Sp. z o.o.',
      'tel. +48 502 108 820<tel:+48502108820>',
      'NIP: 604-022-65-58',
      '',
      '________________________________',
      'Od: Andrzej Demchuk <a.demchuk@fachowcy.co>',
      'Data: wtorek, 1 grudnia 2026 o 21:21',
      'Temat: Przychody 2026',
      '',
      'Przychody 2026',
    ].join('\n')
    const r = splitEmailBody(body)
    expect(r.main).toBe('W załączniku przychody za listopad.')
    expect(r.rest).toContain('Od: Andrzej Demchuk')
    expect(r.rest).not.toContain('<tel:')
  })
  it('stopka bez logo: imię nad telefonem i NIP', () => {
    const r = splitEmailBody('Proszę o fakturę.\n\nJan Kowalski\ntel. 600 100 200\nNIP 1234567890')
    expect(r.main).toBe('Proszę o fakturę.')
    expect(r.rest).toContain('Jan Kowalski')
  })
  it('„Pozdrawiam” zostaje, reszta stopki idzie do rozwinięcia', () => {
    const r = splitEmailBody('Dzień dobry,\nfaktura w załączniku.\nPozdrawiam\nAnna\nul. Długa 1')
    expect(r.main).toBe('Dzień dobry,\nfaktura w załączniku.\nPozdrawiam')
  })
  it('cytat Gmaila i sam przekazany mail', () => {
    expect(splitEmailBody('Ok, dzięki.\n\nW dniu 1.12.2026 o 10:00 Jan <j@x.pl> napisał:\n> treść').main).toBe(
      'Ok, dzięki.',
    )
    const fwd = '---------- Forwarded message ---------\nOd: X <x@y.pl>\nDate: Mon\nFaktura'
    expect(splitEmailBody(fwd)).toEqual({ main: fwd, rest: '' })
  })
})
