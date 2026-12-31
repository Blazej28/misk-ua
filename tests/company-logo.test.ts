import { describe, expect, it } from 'vitest'
import { companyInitials, logoTone } from '@/lib/company/logo'

describe('pole firmy bez logo', () => {
  it('inicjały z dwóch pierwszych słów, bez znaków', () => {
    expect(companyInitials('Budmar Remonty sp. z o.o.')).toBe('BR')
    expect(companyInitials('„Żabka” Łódź')).toBe('ŻŁ')
    expect(companyInitials('Kowalski')).toBe('KO')
    expect(companyInitials('  ')).toBe('?')
  })
  it('ta sama firma ma zawsze ten sam kolor', () => {
    expect(logoTone('firma-1')).toBe(logoTone('firma-1'))
  })
})
