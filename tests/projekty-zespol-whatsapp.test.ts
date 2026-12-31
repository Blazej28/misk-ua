import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeOpts, store, fakeClient } from './bezpieczenstwo/fakedb'
import { matchPerson, matchProjectName, matchRole, parseOwnerCommand } from '@/lib/site-workers/team-core'

// Właściciel prowadzi projekty i ludzi z WhatsAppa: „nowy projekt …”, „przypisz … do … jako …”, „zmień rolę …”,
// „zdejmij … z budowy”, „kto jest na …”. Uprawnienia liczy serwer (canAccessCompany), nie treść wiadomości;
// rola na projekcie to opis – nie zmienia dostępów w aplikacji (company_users bez zmian).

const access = vi.hoisted(() => ({ allowed: new Set<string>() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/auth/company-access', () => ({
  canAccessCompany: async (user: { id: string }, companyId: string, opts: { module?: string; write?: boolean }) =>
    access.allowed.has(`${user.id}:${companyId}:${opts.module}:${opts.write ? 'w' : 'r'}`),
}))
vi.mock('@/lib/modules/server', () => ({
  moduleDisabledMessage: async (companyId: string, m: string) =>
    store.companies?.find(c => c.id === companyId)?.[`off_${m}`] ? 'wyłączony' : null,
}))
vi.mock('@/lib/team-roles-server', () => ({
  listCustomRoles: async (companyId: string) =>
    (store.company_custom_roles ?? []).filter(r => r.company_id === companyId),
  companyIndustry: async () => 'budownictwo',
}))

describe('rozbiór poleceń właściciela', () => {
  it('nowy projekt / budowa / zlecenie z nazwą w oryginalnej pisowni', () => {
    expect(parseOwnerCommand('Nowy projekt Osiedle Łąkowe')).toEqual({
      type: 'create_project',
      name: 'Osiedle Łąkowe',
      kind: 'project',
    })
    expect(parseOwnerCommand('załóż budowę: „Zielone 8”')).toEqual({
      type: 'create_project',
      name: 'Zielone 8',
      kind: 'site',
    })
    expect(parseOwnerCommand('nowe zlecenie Remont łazienki')?.type).toBe('create_project')
  })

  it('przypisanie z rolą i z numerem nowej osoby', () => {
    expect(parseOwnerCommand('przypisz Jana do Zielone 8 jako brygadzista')).toEqual({
      type: 'assign',
      verb: 'przypisz',
      person: 'Jana',
      phone: null,
      project: 'Zielone 8',
      role: 'Brygadzista',
    })
    const c = parseOwnerCommand('dodaj Annę Nowak 600 100 200 do budowy Zielone 8')
    expect(c).toMatchObject({
      type: 'assign',
      person: 'Annę Nowak',
      phone: '600100200',
      project: 'Zielone 8',
      role: null,
    })
  })

  it('rola, zdjęcie z projektu i lista zespołu', () => {
    expect(parseOwnerCommand('zmień rolę Jan na kierownik budowy')).toEqual({
      type: 'set_role',
      person: 'Jan',
      role: 'Kierownik budowy',
    })
    expect(parseOwnerCommand('zdejmij Jana z budowy')).toEqual({ type: 'unassign', person: 'Jana' })
    expect(parseOwnerCommand('kto jest na Zielone 8?')).toEqual({ type: 'team', project: 'Zielone 8' })
    expect(parseOwnerCommand('projekty')).toEqual({ type: 'team', project: null })
  })

  it('nie przejmuje innych poleceń (koszt, dokument, zwykłe pytania)', () => {
    expect(parseOwnerCommand('dodaj koszt 450 zł do projektu Remont za farby')).toBeNull()
    expect(parseOwnerCommand('dodaj fakturę do projektu Remont')).toBeNull()
    expect(parseOwnerCommand('dodaj projekt do faktury')).toBeNull()
    expect(parseOwnerCommand('ile mam VAT do zapłaty?')).toBeNull()
    expect(parseOwnerCommand('Zielone 8h wylewka')).toBeNull()
  })

  it('dopasowanie osoby (odmiana imienia), projektu i roli', () => {
    const people = [{ name: 'Jan Kowalski' }, { name: 'Anna Nowak' }, { name: 'Janina Wiśniewska' }]
    expect(matchPerson('Annę', people).one?.name).toBe('Anna Nowak')
    expect(matchPerson('Jana Kowalskiego', people).one?.name).toBe('Jan Kowalski')
    expect(matchPerson('Jan', people).many.length).toBe(2)
    expect(matchProjectName('zielone', [{ name: 'Zielone 8' }, { name: 'Hala Magnolia' }]).one?.name).toBe('Zielone 8')
    expect(matchRole('brygadzista', [{ id: 'r1', name: 'Brygadzista' }])).toEqual({
      name: 'Brygadzista',
      custom_role_id: 'r1',
    })
    expect(matchRole('pomocnik', [{ id: 'r1', name: 'Brygadzista' }])).toEqual({
      name: 'Pomocnik',
      custom_role_id: null,
    })
  })
})

describe('akcja WhatsApp: projekty i zespół', () => {
  const OWNER = 'u-owner'
  const EMPLOYEE = 'u-emp'
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k]
    fakeOpts.autoId = true
    access.allowed = new Set([`${OWNER}:A:projects:w`, `${OWNER}:A:site_workers:w`, `${OWNER}:A:site_workers:r`])
    store.companies = [
      { id: 'A', name: 'Budex', nip: '1', disabled_modules: null, deleted_at: null },
      { id: 'B', name: 'Obca', nip: '2', disabled_modules: null, deleted_at: null },
    ]
    store.projects = [
      { id: 'pA', name: 'Zielone 8', company_id: 'A', status: 'active' },
      { id: 'pB', name: 'Zielone 8', company_id: 'B', status: 'active' },
    ]
    store.site_workers = [
      { id: 'wA', company_id: 'A', name: 'Jan Kowalski', phone: '+48600100200', active: true },
      { id: 'wB', company_id: 'B', name: 'Piotr Obcy', phone: '+48600999999', active: true },
    ]
    store.site_worker_assignments = []
    store.company_custom_roles = [
      { id: 'rA', company_id: 'A', name: 'Brygadzista' },
      { id: 'rB', company_id: 'B', name: 'Kierownik' },
    ]
    store.company_users = []
  })

  async function send(userId: string, text: string) {
    const { projectTeamAction } = await import('@/lib/whatsapp/actions/project-team')
    const ctx = {
      text,
      normalized: text.toLowerCase(),
      media: [],
      phone: '+48500000000',
      messageId: null,
      user: { id: userId, name: 'X', email: 'x@example.test' },
      company: { id: 'A', name: 'Budex', nip: '1' },
      role: null,
      permissions: [],
      companies: [],
    }
    if (!(await projectTeamAction.match(ctx))) return null
    return projectTeamAction.handle(ctx)
  }

  it('właściciel zakłada projekt; osoba bez uprawnień nie', async () => {
    const r = await send(OWNER, 'nowy projekt Osiedle Lipowe')
    expect(r?.reply).toMatch(/Utworzyłam projekt „Osiedle Lipowe”/)
    expect(store.projects.filter(p => p.name === 'Osiedle Lipowe')).toEqual([
      expect.objectContaining({ company_id: 'A', kind: 'project', status: 'active', created_by: OWNER }),
    ])
    const denied = await send(EMPLOYEE, 'nowy projekt Cudzy')
    expect(denied?.reply).toMatch(/Nie możesz zakładać projektów/)
    expect(store.projects.some(p => p.name === 'Cudzy')).toBe(false)
  })

  it('przypisanie z rolą z „Ról w firmie” – tylko pracownik i rola tej firmy, bez zmiany dostępów', async () => {
    const r = await send(OWNER, 'przypisz Jana do Zielone 8 jako brygadzista')
    expect(r?.reply).toMatch(/Jan Kowalski \(Brygadzista\) – przypisany do projektu „Zielone 8”/)
    expect(store.site_worker_assignments).toEqual([
      expect.objectContaining({
        company_id: 'A',
        worker_id: 'wA',
        project_id: 'pA',
        role_name: 'Brygadzista',
        custom_role_id: 'rA',
      }),
    ])
    expect(store.company_users).toEqual([])
    // pracownik innej firmy nie jest widoczny
    const other = await send(OWNER, 'przypisz Piotra do Zielone 8')
    expect(other?.reply).toMatch(/Nie znalazłam osoby/)
  })

  it('pracownik bez uprawnień nie przypisuje ludzi', async () => {
    const r = await send(EMPLOYEE, 'przypisz Jana do Zielone 8 jako brygadzista')
    expect(r?.reply).toMatch(/Nie możesz przypisywać ludzi/)
    expect(store.site_worker_assignments).toEqual([])
  })

  it('nowa osoba z numerem trafia do kartoteki i na projekt', async () => {
    const r = await send(OWNER, 'dodaj Anna Nowak 050 122 23 33 do Zielone 8')
    expect(r?.reply).toMatch(/Dodałam tę osobę do pracowników firmy/)
    const w = store.site_workers.find(x => x.name === 'Anna Nowak')
    expect(w).toMatchObject({ company_id: 'A', phone: '+380501222333', kind: 'employee' })
    expect(store.site_worker_assignments).toEqual([expect.objectContaining({ worker_id: w!.id, project_id: 'pA' })])
  })

  it('osoba z kontem w firmie: numer z konta', async () => {
    store.company_users = [
      { company_id: 'A', user_id: 'u-ola', users: { name: 'Ola Zielińska', phone: '050 233 34 44' } },
    ]
    const r = await send(OWNER, 'przypisz Olę do Zielone 8')
    expect(r?.reply).toMatch(/Ola Zielińska – przypisany/)
    expect(store.site_workers.find(x => x.name === 'Ola Zielińska')).toMatchObject({ phone: '+380502333444' })
  })

  it('zmiana roli, lista zespołu i zdjęcie z projektu', async () => {
    await send(OWNER, 'przypisz Jana do Zielone 8')
    const role = await send(OWNER, 'zmień rolę Jan na brygadzista')
    expect(role?.reply).toMatch(/rola „Brygadzista” na projekcie „Zielone 8”/)
    const team = await send(OWNER, 'kto jest na Zielone 8')
    expect(team?.reply).toMatch(/Zielone 8: Jan Kowalski \(Brygadzista\)/)
    const off = await send(OWNER, 'zdejmij Jana z budowy')
    expect(off?.reply).toMatch(/zdjęty z projektu „Zielone 8”/)
  })

  it('„dodaj X do Y” bez projektu i numeru oddaje wiadomość dalej', async () => {
    expect(await send(OWNER, 'dodaj Jana do grupy')).toBeNull()
  })

  it('wyłączony moduł: podpowiedź, gdzie go włączyć', async () => {
    store.companies[0].off_site_workers = true
    const r = await send(OWNER, 'przypisz Jana do Zielone 8')
    expect(r?.reply).toMatch(/Moduł „Pracownicy na budowach” jest wyłączony/)
  })
})
