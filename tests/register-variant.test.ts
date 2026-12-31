import { describe, expect, it } from 'vitest'
import { pickRegisterForm, REGISTER_FORM_DEFAULT } from '@/lib/register/variant'

const q = (s: string) => new URLSearchParams(s)

describe('pickRegisterForm – krótki albo pełny formularz rejestracji', () => {
  it('domyślnie pełny formularz (decyzja 19.12.2026), krótki pod ?formularz=prosty', () => {
    expect(REGISTER_FORM_DEFAULT).toBe('pelny')
    expect(pickRegisterForm(q(''))).toBe('pelny')
    expect(pickRegisterForm(q('utm_source=facebook'))).toBe('pelny')
    expect(pickRegisterForm(q('formularz=prosty'))).toBe('prosty')
    expect(pickRegisterForm(q('pol=ABC123&klient=1'), 'prosty')).toBe('prosty')
    expect(pickRegisterForm(q('typ=biuro'), 'prosty')).toBe('prosty')
  })
  it('zaproszenia i link księgowej zawsze w pełnym formularzu', () => {
    expect(pickRegisterForm(q('next=/join/tok'))).toBe('pelny')
    expect(pickRegisterForm(q('invite=tok'))).toBe('pelny')
    expect(pickRegisterForm(q('ref=KOD'))).toBe('pelny')
    expect(pickRegisterForm(q('ref=KOD&formularz=prosty'))).toBe('pelny')
  })
  it('?formularz= wymusza wersję, a zmiana domyślnej przywraca stary formularz', () => {
    expect(pickRegisterForm(q('formularz=pelny'))).toBe('pelny')
    expect(pickRegisterForm(q('formularz=pelny'), 'prosty')).toBe('pelny')
    expect(pickRegisterForm(q(''), 'prosty')).toBe('prosty')
  })
})
