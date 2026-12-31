import { describe, expect, it } from 'vitest'
import {
  cleanMailDraft,
  cleanScreens,
  findScreen,
  openTarget,
  pickActions,
  safeInternalHref,
} from '@/lib/si-msk/assistant-actions-core'
import { OPEN_VERBS, SCREEN_ALIASES, SCREEN_STOP_WORDS } from '@/lib/si-msk/assistant-actions-texts'
import { normalizeText } from '@/lib/whatsapp/router'

const SCREENS = cleanScreens([
  { title: 'Panel klienta', href: '/client' },
  { title: 'Faktury', href: '/invoices' },
  { title: 'Закупівлі – вхідні рахунки', href: '/invoices?tab=purchases' },
  { title: 'Moje dokumenty', href: '/client/documents' },
  { title: 'Rachunki firmy', href: '/invoices/bank/accounts' },
  { title: 'Poczta', href: '/poczta' },
  { title: 'Faktury z KSeF', href: '/ksef' },
  { title: 'Faktury cykliczne', href: '/invoices/recurring' },
  { title: 'Zła', href: 'https://evil.example/x' },
  { title: 'API', href: '/api/si-msk/chat' },
])
const find = (t: string) =>
  findScreen(t, SCREENS, { normalize: normalizeText, stop: SCREEN_STOP_WORDS, aliases: SCREEN_ALIASES })
const target = (t: string) => openTarget(normalizeText(t), OPEN_VERBS)
describe('MiSKA-асистентка UA: відкриття екранів', () => {
  it('лише адреси в застосунку', () => {
    expect(SCREENS.map(s => s.href)).not.toContain('https://evil.example/x')
    expect(SCREENS.map(s => s.href)).not.toContain('/api/si-msk/chat')
    expect(safeInternalHref('//evil.example')).toBeNull()
    expect(safeInternalHref('javascript:alert(1)')).toBeNull()
    expect(safeInternalHref('https://mojasuperksiegowa.pl/invoices?tab=sales')).toBe('/invoices?tab=sales')
  })
  it('розпізнає команду (UA, RU, PL)', () => {
    expect(target('Відкрий закупівлі')).toBe(normalizeText('закупівлі'))
    expect(target('перейди до пошти')).toBe(normalizeText('пошти'))
    expect(target('открой почту')).toBe(normalizeText('почту'))
    expect(target('otwórz zakupy')).toBe('zakupy')
    expect(target('Скільки рахунків прострочено?')).toBeNull()
  })
  it('знаходить екран', () => {
    expect(find('закупівлі').screen?.href).toBe('/invoices?tab=purchases')
    expect(find('пошта').screen?.href).toBe('/poczta')
    expect(find('poczta').screen?.href).toBe('/poczta')
    expect(find('склад').screen).toBeNull()
  })
})

describe('MiSKa-asystentka: mail i akcje', () => {
  it('szkic maila: tylko poprawne adresy, bez znaków sterujących', () => {
    const d = cleanMailDraft({
      do: 'jan@firma.pl, Kowalski',
      temat: 'Spotkanie\u0007',
      tresc: 'Dzień dobry',
      odpowiedz: false,
    })
    expect(d.to).toBe('jan@firma.pl')
    expect(d.subject).toBe('Spotkanie')
    expect(d.reply).toBe(false)
  })
  it('ostatnia akcja danego rodzaju wygrywa', () => {
    const a = pickActions([
      { type: 'navigate', href: '/a', title: 'A' },
      { type: 'navigate', href: '/b', title: 'B' },
      { type: 'copy', text: 'x', label: 'x' },
    ])
    expect(a).toHaveLength(2)
    expect(a.find(x => x.type === 'navigate')).toMatchObject({ href: '/b' })
  })
})

describe('MiSKa-asystentka: przetłumaczone menu', () => {
  it('rozumie nazwę z języka interfejsu i polską z kodu', () => {
    const list = [
      { title: 'Nákupy', href: '/invoices?tab=purchases', alt: 'Zakupy – faktury kosztowe' },
      { title: 'Pošta', href: '/poczta', alt: 'Poczta' },
    ]
    const f = (t: string) => findScreen(t, list, { normalize: normalizeText }).screen?.href
    expect(f('nakupy')).toBe('/invoices?tab=purchases')
    expect(f('zakupy')).toBe('/invoices?tab=purchases')
    expect(f('posta')).toBe('/poczta')
  })
})
