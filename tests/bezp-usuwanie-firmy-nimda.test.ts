import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Panel superadmina „Usunięte firmy” (migracja 415): trwałe usunięcie tylko przez misk_purge_company
 * (bez zwykłego DELETE), przywrócenie nie nadpisuje NIP aktywnej firmy.
 */
type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
const calls: { op: string; table?: string; fn?: string; args?: unknown }[] = []
let rpcError: { message: string; code: string } | null = null

vi.mock('@/lib/company-lifecycle', () => ({
  requireSuperAdmin: async () => ({ user: { id: 'sa', name: 'Super' } }),
  logCompanyEvent: async () => {},
}))
const files = { queued: true, ok: true, run: 0, keep: 0 }
vi.mock('@/lib/storage/delete-queue', () => ({
  queueCompanyFilesDeletion: async () => {
    calls.push({ op: 'queue' })
    return {
      queued: files.queued,
      run: async () => (files.run++, { ok: files.ok }),
      keep: async () => void files.keep++,
    }
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ op: 'rpc', fn, args })
      return { data: rpcError ? null : { purged: 'C' }, error: rpcError }
    },
    from: (table: string) => {
      const f: ((r: Row) => boolean)[] = []
      let op = 'select'
      const q: Record<string, unknown> = {}
      const rows = () => (tables[table] ?? []).filter(r => f.every(x => x(r)))
      Object.assign(q, {
        select: () => q,
        limit: () => q,
        order: () => q,
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        neq: (k: string, v: unknown) => (f.push(r => r[k] !== v), q),
        is: (k: string, v: unknown) => (f.push(r => (r[k] ?? null) === v), q),
        update: () => ((op = 'update'), q),
        delete: () => ((op = 'delete'), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => {
          if (op !== 'select') calls.push({ op, table })
          res({ data: rows(), error: null })
        },
      })
      return q
    },
  }),
}))

const post = async (body: Row) => {
  const { POST } = await import('@/app/api/nimda/deleted-companies/route')
  return POST(new NextRequest('https://x/api/nimda/deleted-companies', { method: 'POST', body: JSON.stringify(body) }))
}

beforeEach(() => {
  calls.length = 0
  Object.assign(files, { queued: true, ok: true, run: 0, keep: 0 })
  rpcError = null
  vi.stubEnv('MISK_COMPANY_PURGE_ENABLED', '1')
  tables = {
    companies: [{ id: 'C', name: 'Usunięta', nip: '5260250995', deleted_at: '2026-01-01', retain_until: '2026-02-01' }],
  }
})

describe('nimda – usunięte firmy', () => {
  it('bez flagi trwałe usunięcie jest wstrzymane: 423, bez wywołania bazy (decyzja D-05)', async () => {
    vi.stubEnv('MISK_COMPANY_PURGE_ENABLED', '')
    const res = await post({ action: 'purge', companyId: 'C', confirmNip: '5260250995' })
    expect(res.status).toBe(423)
    expect(calls.find(c => c.op === 'rpc')).toBeUndefined()
    expect(calls.find(c => c.op === 'delete')).toBeUndefined()
  })

  it('trwałe usunięcie idzie przez misk_purge_company z powodem, bez DELETE na companies', async () => {
    const res = await post({
      action: 'purge',
      companyId: 'C',
      confirmNip: '526-025-09-95',
      reason: ' polecenie klienta ',
    })
    expect(res.status).toBe(200)
    expect(calls.find(c => c.op === 'delete')).toBeUndefined()
    const rpc = calls.find(c => c.op === 'rpc')
    expect(rpc?.fn).toBe('misk_purge_company')
    expect(rpc?.args).toMatchObject({ p_company: 'C', p_actor_id: 'sa', p_legal_hold_reason: 'polecenie klienta' })
    // Zlecenie usunięcia plików powstaje przed usunięciem danych
    expect(calls.map(c => c.op).filter(o => o !== 'update')).toEqual(['queue', 'rpc'])
    expect(await res.json()).toEqual({ success: true, filesPending: false })
  })

  it('awaria magazynu: dane usunięte, a pliki czekają w kolejce i widać to w odpowiedzi', async () => {
    files.ok = false
    const res = await post({ action: 'purge', companyId: 'C', confirmNip: '5260250995' })
    expect(await res.json()).toEqual({ success: true, filesPending: true })
  })

  it('bez zapisanego zlecenia plików nic się nie usuwa', async () => {
    files.queued = false
    expect((await post({ action: 'purge', companyId: 'C', confirmNip: '5260250995' })).status).toBe(503)
    expect(calls.find(c => c.op === 'rpc')).toBeUndefined()
  })

  it('utracona odpowiedź bazy: zlecenie zostaje, bo firma mogła już zniknąć', async () => {
    rpcError = { message: 'connection terminated', code: '08006' }
    expect((await post({ action: 'purge', companyId: 'C', confirmNip: '5260250995' })).status).toBe(500)
    expect(files).toMatchObject({ run: 0, keep: 0 })
  })

  it('odmowa bazy (termin, okres przechowywania) wraca jako 409 z komunikatem', async () => {
    rpcError = { message: 'Termin przechowywania danych firmy mija 2027-01-01', code: 'P0001' }
    const res = await post({ action: 'purge', companyId: 'C', confirmNip: '5260250995' })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/Termin przechowywania/)
    expect(files).toMatchObject({ run: 0, keep: 1 })
  })

  it('przywrócenie przy NIP zajętym przez aktywną firmę: 409, bez zmian', async () => {
    tables.companies.push({ id: 'D', name: 'Nowa', nip: '5260250995', deleted_at: null })
    const res = await post({ action: 'restore', companyId: 'C' })
    expect(res.status).toBe(409)
    expect(calls.find(c => c.op === 'update')).toBeUndefined()
  })

  it('przywrócenie bez konfliktu działa', async () => {
    const res = await post({ action: 'restore', companyId: 'C' })
    expect(res.status).toBe(200)
    expect(calls.find(c => c.op === 'update')).toBeDefined()
  })

  it('termin przechowywania z przeszłości: 400, bez zmiany (nie otwiera od razu trwałego usunięcia)', async () => {
    const res = await post({ action: 'set-retention', companyId: 'C', retainUntil: '2020-01-01' })
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toMatch(/przeszłości/)
    expect(calls.find(c => c.op === 'update')).toBeUndefined()
  })

  it('termin przechowywania w przyszłości zapisuje się', async () => {
    const future = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10)
    const res = await post({ action: 'set-retention', companyId: 'C', retainUntil: future })
    expect(res.status).toBe(200)
    expect(calls.find(c => c.op === 'update')).toBeDefined()
  })
})
