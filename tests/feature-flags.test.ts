import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

let me: Record<string, unknown> | null = null
let settingsError = false
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me, getSession: async () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => {
    const db = fakeClient()
    return {
      ...db,
      from: (t: string) => {
        if (t === 'system_settings' && settingsError) {
          const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { message: 'x' } }) }
          return q
        }
        return db.from(t)
      },
    }
  },
}))

import { parseFlagSettings, parsePilots, resolveFlag } from '@/lib/feature-flags/core'
import { featureOn, featuresFor } from '@/lib/feature-flags/server'
import { POST } from '@/app/api/user/features/route'

const user = (over = {}) => ({ id: 'u', email: 'U@x.pl', role: 'company_owner', is_demo: false, ...over })
const setMode = (mode: string, pilots: string[] = []) => {
  store.system_settings = [{ key: 'feature_flags', value: JSON.stringify({ workspace_v2: { mode, pilots } }) }]
}
const setPref = (enabled: boolean) => {
  store.user_feature_prefs = [{ user_id: 'u', flag: 'workspace_v2', enabled }]
}
const post = (body: unknown) =>
  POST(new NextRequest('https://x/api/user/features', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.system_settings = []
  store.user_feature_prefs = []
  settingsError = false
  me = user()
})

describe('przełączniki nowych widoków', () => {
  it('bez ustawień: obecny użytkownik nic nie widzi, demo ma nowy układ, superadmin może włączyć', async () => {
    expect((await featuresFor(user())).workspace_v2).toEqual({ on: false, canSwitch: false })
    expect((await featuresFor(user({ is_demo: true }))).workspace_v2).toEqual({ on: true, canSwitch: true })
    expect((await featuresFor(user({ role: 'super_admin' }))).workspace_v2).toEqual({ on: false, canSwitch: true })
    // Specyfikacja faktury biura jest w pilotażu: poza nim niewidoczna, w demo do włączenia
    expect((await featuresFor(user())).office_billing_v2).toEqual({ on: false, canSwitch: false })
    expect((await featuresFor(user({ is_demo: true }))).office_billing_v2).toEqual({ on: false, canSwitch: true })
  })

  it('wyłącznik globalny wygrywa z wyborem osoby, a po ponownym włączeniu wybór wraca', async () => {
    setPref(true)
    setMode('optin')
    expect(await featureOn(user(), 'workspace_v2')).toBe(true)
    setMode('off')
    expect((await featuresFor(user({ role: 'super_admin' }))).workspace_v2).toEqual({ on: false, canSwitch: false })
    expect(await featureOn(user({ is_demo: true }), 'workspace_v2')).toBe(false)
    setMode('optin')
    expect(await featureOn(user(), 'workspace_v2')).toBe(true)
  })

  it('pilotaż: tylko osoby z listy, wielkość liter w e-mailu bez znaczenia', async () => {
    setPref(true)
    setMode('pilot', ['inna@x.pl'])
    expect(await featureOn(user(), 'workspace_v2')).toBe(false)
    setMode('pilot', ['u@X.pl'])
    expect(await featureOn(user(), 'workspace_v2')).toBe(true)
  })

  it('włączone u wszystkich: można wrócić do klasycznego układu', async () => {
    setMode('on')
    expect(await featureOn(user(), 'workspace_v2')).toBe(true)
    setPref(false)
    expect(await featureOn(user(), 'workspace_v2')).toBe(false)
  })

  it('błąd odczytu trybu globalnego = dotychczasowy widok', async () => {
    setPref(true)
    settingsError = true
    expect(await featureOn(user({ role: 'super_admin' }), 'workspace_v2')).toBe(false)
  })

  it('uszkodzone ustawienie i nieznany tryb wracają do domyślnych', () => {
    expect(parseFlagSettings('{zepsute').workspace_v2).toEqual({ mode: 'pilot', pilots: [] })
    expect(parseFlagSettings({ workspace_v2: { mode: 'inny' } }).workspace_v2.mode).toBe('pilot')
    expect(parsePilots('A@x.pl, a@x.pl\nzle  b@y.pl')).toEqual(['a@x.pl', 'b@y.pl'])
    expect(resolveFlag('workspace_v2', { mode: 'optin', pilots: [] }, user()).canSwitch).toBe(true)
  })

  it('API: zapisuje tylko własny wybór i tylko, gdy przełącznik jest dostępny', async () => {
    expect((await post({ flag: 'workspace_v2', enabled: true })).status).toBe(403)
    setMode('optin')
    expect((await post({ flag: 'workspace_v2', enabled: true, user_id: 'ktos-inny' })).status).toBe(200)
    expect(store.user_feature_prefs).toHaveLength(1)
    expect(store.user_feature_prefs[0]).toMatchObject({ user_id: 'u', flag: 'workspace_v2', enabled: true })
    expect((await post({ flag: 'nieznana', enabled: true })).status).toBe(400)
    expect((await post({ flag: 'workspace_v2', enabled: 'tak' })).status).toBe(400)
    me = null
    expect((await post({ flag: 'workspace_v2', enabled: true })).status).toBe(401)
  })

  it('API: w „Widoku jako użytkownik” nie zmienia cudzego wyboru', async () => {
    setMode('optin')
    me = user({ previewBy: { id: 'sa', name: 'SA', email: 'sa@x.pl' } })
    expect((await post({ flag: 'workspace_v2', enabled: true })).status).toBe(403)
    expect(store.user_feature_prefs).toHaveLength(0)
  })
})
