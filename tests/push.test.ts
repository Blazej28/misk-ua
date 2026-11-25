import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { previewText } from '@/lib/push/send'

describe('powiadomienia push – treść dymka', () => {
  it('skraca długą wiadomość do jednej linii', () => {
    const t = previewText('Dzień dobry,\n\n' + 'a'.repeat(300), 0)
    expect(t.length).toBe(140)
    expect(t).not.toContain('\n')
    expect(t.endsWith('…')).toBe(true)
  })
  it('pusta treść z plikami opisuje załączniki', () => {
    expect(previewText('  ', 1)).toBe('📎 Załącznik')
    expect(previewText('', 3)).toBe('📎 Załączniki: 3')
  })
})
