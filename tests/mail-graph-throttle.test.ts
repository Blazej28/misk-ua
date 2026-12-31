import { afterEach, describe, expect, it, vi } from 'vitest'
import { openGraphSession } from '@/lib/mail/graph'

describe('Microsoft Graph – limit zapytań do skrzynki', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('najwyżej 2 zapytania naraz i ponowienie po 429', async () => {
    let active = 0
    let peak = 0
    let throttled = false
    vi.stubGlobal('fetch', async (url: string) => {
      active++
      peak = Math.max(peak, active)
      await new Promise(r => setTimeout(r, 20))
      active--
      if (!throttled && url.includes('/mailFolders?')) {
        throttled = true
        return new Response(
          JSON.stringify({
            error: { code: 'ApplicationThrottled', message: 'Application is over its MailboxConcurrency limit.' },
          }),
          { status: 429, headers: { 'Retry-After': '1' } },
        )
      }
      if (url.includes('/mailFolders?'))
        return new Response(
          JSON.stringify({ value: [{ id: 'A', displayName: 'Inbox', unreadItemCount: 1, totalItemCount: 2 }] }),
          { status: 200 },
        )
      const wk = url.match(/mailFolders\/(\w+)\?/)?.[1] ?? 'x'
      return new Response(JSON.stringify({ id: wk === 'inbox' ? 'A' : wk }), { status: 200 })
    })
    const folders = await openGraphSession('tok-test-1').folders()
    expect(folders[0]).toMatchObject({ id: 'A', role: 'inbox', unread: 1 })
    expect(throttled).toBe(true)
    expect(peak).toBeLessThanOrEqual(2)
  })

  it('po wyczerpaniu prób – krótki komunikat „busy”, nie surowy tekst Microsoftu', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 429, headers: { 'Retry-After': '5' } }))
    await expect(openGraphSession('tok-test-2').list('inbox', 0, '')).rejects.toMatchObject({
      code: 'busy',
      status: 503,
    })
  }, 20000)
})
