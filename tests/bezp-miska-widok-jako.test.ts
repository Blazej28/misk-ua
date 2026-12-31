import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CompanyAccess } from '@/lib/auth/company-access'

/**
 * „Widok jako” (superadmin ogląda konto innej osoby): polecenia MiSKi, które zapisują coś w imieniu oglądanej
 * osoby (wiadomość do księgowej, pobranie z KSeF, koszt projektu, zapowiedź zakupu), nie działają – jak
 * potwierdzanie zapisów (/api/si-msk/potwierdz → 403) i planowana nieobecność. Audyt 16.12.2026, A3-05.
 */
const addMessage = vi.fn(async () => ({ id: 'm1' }))
const fetchKsef = vi.fn(async () => 'pobrano')
const projectHandle = vi.fn(async () => ({ reply: 'koszt dodany' }))
const purchaseHandle = vi.fn(async () => ({ reply: 'zakup zapowiedziany' }))

const canWrite = vi.fn(async () => true)
vi.mock('@/lib/auth/company-access', () => ({ canAccessCompany: canWrite }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/messages/service', () => ({ addMessage }))
vi.mock('@/lib/ksef/miska-fetch', () => ({ fetchKsefForMiska: fetchKsef }))
vi.mock('@/lib/whatsapp/actions/message', () => ({
  accountantThreadFor: async () => 't1',
  hasMessagePrefix: (n: string) => n.startsWith('do ksiegowej'),
  stripMessagePrefix: (t: string) => t.replace(/^do księgowej:\s*/i, ''),
}))
vi.mock('@/lib/whatsapp/actions/project-cost', () => ({
  projectCostAction: { match: async () => true, handle: projectHandle },
}))
vi.mock('@/lib/whatsapp/actions/purchase-notice', () => ({
  purchaseNoticeAction: { match: async () => true, handle: purchaseHandle },
}))
vi.mock('@/lib/whatsapp/actions/absence', () => ({ absenceAction: { match: async () => false, handle: vi.fn() } }))
vi.mock('@/lib/inspections/miska', () => ({ inspectionCommand: async () => null }))
vi.mock('@/lib/hr/contracts/register-chat', () => ({ mayBeContractChat: () => false, handleContractChat: vi.fn() }))

const access = (previewBy?: string) =>
  ({
    role: 'company_owner',
    isSuperAdmin: false,
    permissions: ['ksef', 'finance', 'documents'],
    previewBy,
    user: { id: 'u1', name: 'Jan', email: 'j@x.pl', previewBy },
  }) as unknown as CompanyAccess

beforeEach(() => vi.clearAllMocks())

describe('MiSKa: polecenia zapisujące w „Widoku jako”', () => {
  it('bez „Widoku jako” wiadomość do księgowej idzie', async () => {
    const { runMiskaCommand } = await import('@/lib/si-msk/commands')
    await runMiskaCommand({ companyId: 'C', access: access(), question: 'do księgowej: czy mogę odliczyć laptop?' })
    expect(addMessage).toHaveBeenCalledTimes(1)
  })
  it('w „Widoku jako”: wiadomość do księgowej NIE jest wysyłana w imieniu oglądanej osoby', async () => {
    const { runMiskaCommand } = await import('@/lib/si-msk/commands')
    await runMiskaCommand({ companyId: 'C', access: access('sa1'), question: 'do księgowej: test' })
    expect(addMessage).not.toHaveBeenCalled()
  })
  it('w „Widoku jako”: bez pobierania z KSeF, kosztu projektu i zapowiedzi zakupu', async () => {
    const { runMiskaCommand } = await import('@/lib/si-msk/commands')
    await runMiskaCommand({ companyId: 'C', access: access('sa1'), question: 'Pobierz faktury z KSeF' })
    await runMiskaCommand({ companyId: 'C', access: access('sa1'), question: 'kupiłem farbę 200 zł na projekt Dom' })
    expect(fetchKsef).not.toHaveBeenCalled()
    expect(projectHandle).not.toHaveBeenCalled()
    expect(purchaseHandle).not.toHaveBeenCalled()
  })
  it('w „Widoku jako”: bez zapisywania załączników maila (akcja w oknie Poczty)', async () => {
    const { runMiskaCommand } = await import('@/lib/si-msk/commands')
    const r = await runMiskaCommand({
      companyId: 'C',
      access: access('sa1'),
      question: 'dodaj załącznik do zakupów',
      page: { mail: { subject: 'Faktura', attachments: [{ id: 'a1', name: 'fv.pdf' }] } } as never,
    })
    expect(r?.clientAction).toBeUndefined()
  })
  it('w „Widoku jako” pomoc nadal działa', async () => {
    const { runMiskaCommand } = await import('@/lib/si-msk/commands')
    const r = await runMiskaCommand({ companyId: 'C', access: access('sa1'), question: 'pomoc' })
    expect(r?.intent).toBe('polecenie: pomoc')
  })
})

describe('MiSKa: polecenia zapisujące bez prawa zapisu („Tylko podgląd”, zawieszone biuro)', () => {
  it('nic nie zapisuje, a pomoc nadal działa', async () => {
    canWrite.mockResolvedValue(false)
    const { runMiskaCommand } = await import('@/lib/si-msk/commands')
    for (const question of [
      'do księgowej: test',
      'Pobierz faktury z KSeF',
      'kupiłem farbę 200 zł na projekt Dom',
      'zapowiadam zakup laptopa',
    ])
      expect(await runMiskaCommand({ companyId: 'C', access: access(), question })).toBeNull()
    expect(canWrite).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), 'C', { write: true })
    expect(addMessage).not.toHaveBeenCalled()
    expect(fetchKsef).not.toHaveBeenCalled()
    expect(projectHandle).not.toHaveBeenCalled()
    expect(purchaseHandle).not.toHaveBeenCalled()
    expect((await runMiskaCommand({ companyId: 'C', access: access(), question: 'pomoc' }))?.intent).toBe(
      'polecenie: pomoc',
    )
  })
})
