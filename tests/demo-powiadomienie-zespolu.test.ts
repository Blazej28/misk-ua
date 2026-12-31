import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Demo nie wysyła nic na zewnątrz; wyjątkiem jest powiadomienie do zespołu MiSK o prośbie o telefon.
vi.mock('@/lib/demo/guard', () => ({
  DEMO_BLOCKED_MESSAGE: 'demo',
  isDemoRequest: async () => true,
  anyDemoEmail: async (l: string[]) => l.some(e => e.endsWith('@demo.misk.work')),
}))

const msg = { to: ['zespol@example.test'], subject: 's', html: 'h' }
const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'e1' }), { status: 200 }))

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('RESEND_API_KEY', 'k')
  vi.stubEnv('EMAIL_FROM', 'MiSK <a@example.test>')
  fetchMock.mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('e-mail z sesji demo', () => {
  it('zwykła wiadomość nie wychodzi, powiadomienie zespołu wychodzi, ale nie na adres konta demo', async () => {
    const { sendEmail } = await import('@/lib/email/send')
    expect(await sendEmail(msg)).toEqual({ error: 'demo' })
    expect(await sendEmail({ ...msg, teamNotice: true, to: ['gosc-1@demo.misk.work'] })).toEqual({ error: 'demo' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await sendEmail({ ...msg, teamNotice: true })).toEqual({ id: 'e1' })
  })

  it('teamNotice ustawia tylko powiadomienie o leadzie z demo', async () => {
    const { execFileSync } = await import('node:child_process')
    const files = execFileSync('git', ['grep', '-l', 'teamNotice: true', '--', 'app', 'lib', 'components'], {
      encoding: 'utf8',
    })
    expect(files.trim().split('\n')).toEqual(['lib/demo/notify.ts'])
  })
})
