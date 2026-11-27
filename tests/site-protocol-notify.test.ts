import { describe, expect, it } from 'vitest'
import { getsProtocolNotice } from '@/lib/invoicing/site-protocol-notify-core'

describe('powiadomienie o nowym protokole', () => {
  it('dostają wszyscy w firmie poza Kadrami i księgowymi', () => {
    for (const r of ['company_owner', 'company_admin', 'invoicer', 'viewer']) expect(getsProtocolNotice(r)).toBe(true)
    for (const r of ['hr', 'accountant', 'accountant_admin']) expect(getsProtocolNotice(r)).toBe(false)
    expect(getsProtocolNotice(null)).toBe(false)
  })
})
