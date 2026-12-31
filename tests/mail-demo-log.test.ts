import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/kinds'
import { logMailError } from '@/lib/email/log'

afterEach(() => vi.restoreAllMocks())

describe('logMailError', () => {
  it('blokada demo to informacja, prawdziwa awaria wysyłki to błąd', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    logMailError('[test] email failed:', DEMO_BLOCKED_MESSAGE)
    expect(info).toHaveBeenCalledWith('[test] email failed:', DEMO_BLOCKED_MESSAGE)
    expect(error).not.toHaveBeenCalled()
    logMailError('[test] email failed:', 'Błąd wysyłki (500)')
    expect(error).toHaveBeenCalledWith('[test] email failed:', 'Błąd wysyłki (500)')
  })
})
