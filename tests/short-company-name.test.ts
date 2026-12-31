import { expect, test } from 'vitest'
import { shortCompanyName as s } from '@/lib/email/signature'
test('short', () => {
  expect(s('ACCOUNT BIURO RACHUNKOWE SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe(
    'ACCOUNT BIURO RACHUNKOWE Sp. z o.o.',
  )
  expect(s('"MSMAKOL" P. BALCZUKIEWICZ D. BALCZUKIEWICZ SPÓŁKA JAWNA')).toBe(
    '"MSMAKOL" P. BALCZUKIEWICZ D. BALCZUKIEWICZ Sp.j.',
  )
  expect(s('Alfa, spoločnosť s ručením obmedzeným')).toBe('Alfa s.r.o.')
  expect(s('ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ "АЛЬФА"')).toBe('ТОВ "АЛЬФА"')
  expect(s('Фізична особа-підприємець Іванов')).toBe('ФОП Іванов')
})
