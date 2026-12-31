import { afterEach, describe, expect, it, vi } from 'vitest'
import { PODPIS_ZAUFANY_URL, openSigner } from '@/lib/gov/open-signer'

const browser = (coarse: boolean, tab: { opener: unknown } | null) => {
  const open = vi.fn(() => tab)
  vi.stubGlobal('window', { matchMedia: () => ({ matches: coarse }), open })
  return open
}

describe('openSigner – otwarcie podpis.gov.pl po pobraniu pliku', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('na komputerze otwiera nową kartę bez dostępu do programu', () => {
    const tab = { opener: {} as unknown }
    const open = browser(false, tab)
    expect(openSigner()).toBe(true)
    expect(open).toHaveBeenCalledWith(PODPIS_ZAUFANY_URL, '_blank')
    expect(tab.opener).toBeNull()
  })

  it('zablokowana karta → false', () => {
    browser(false, null)
    expect(openSigner()).toBe(false)
  })

  it('na telefonie nie zasłania pytania o zapisanie pliku', () => {
    const open = browser(true, { opener: null })
    expect(openSigner()).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })
})
