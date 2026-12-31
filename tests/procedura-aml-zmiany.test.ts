import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Pilnowanie procedury AML: zmiana ustawy w kompendium → nowa wersja i jedno powiadomienie biura. */

type Row = Record<string, unknown>
const main: Record<string, Row[]> = {}
const law: Record<string, Row[]> = {}
const mails: string[] = []

const client = (db: Record<string, Row[]>) => ({
  from: (name: string) => {
    let rows = [...(db[name] ??= [])]
    let error: { code: string; message: string } | null = null
    const at = (r: Row, c: string) => c.split('.').reduce<unknown>((o, k) => (o as Row | undefined)?.[k], r)
    const q: Record<string, unknown> = {
      select: () => q,
      order: () => q,
      limit: () => q,
      range: (a: number, b: number) => ((rows = rows.slice(a, b + 1)), q),
      eq: (c: string, v: unknown) => ((rows = rows.filter(r => at(r, c) === v)), q),
      is: (c: string) => ((rows = rows.filter(r => at(r, c) == null)), q),
      not: (c: string) => ((rows = rows.filter(r => at(r, c) != null)), q),
      in: (c: string, v: unknown[]) => ((rows = rows.filter(r => v.includes(at(r, c)))), q),
      insert: (r: Row | Row[]) => {
        for (const x of [r].flat())
          if (
            name === 'aml_procedure_notices' &&
            db[name].some(y => y.office_key === x.office_key && y.law_key === x.law_key)
          )
            error = { code: '23505', message: 'dup' }
          else db[name].push(x)
        return q
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error }).then(ok),
    }
    return q
  },
})
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => client(main) }))
vi.mock('@/lib/kompendium/db', () => ({ knowledgeClient: () => client(law) }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: async (m: { to: string[] }) => (mails.push(m.to[0]), { id: '1' }),
}))

import { procedureText } from '@/lib/aml/texts'
import {
  allEffectiveFrom,
  AML_ACT,
  buildProcedure,
  lawKey,
  PROCEDURE_LAW_DATE,
  procedureChanges,
  SECTION_ARTICLES,
  upcomingChanges,
} from '@/lib/aml/procedure-core'
import { notifyProcedureOffices } from '@/lib/aml/procedure-server'

const unit = (n: string, body: string, from = '1900-01-01', to: string | null = null) => ({
  act_eli: AML_ACT,
  unit: `art. ${n}`,
  body,
  valid_from: from,
  valid_to: to,
})
const A49 =
  'Art. 49. 1. Przechowują przez okres 5 lat, licząc od\ndnia zakończenia.\n2. Wyniki analiz przechowują 5 lat.'
const A49_NEW =
  'Art. 49. 1. Przechowują przez okres 10 lat, licząc od dnia zakończenia.\n2. Wyniki analiz przecho-\nwują 5 lat.'
const O = { office: 'Biuro Test', responsible: 'Jan Testowy', adopted: '2027-02-02' }

describe('zmiany ustawy a procedura', () => {
  it('każdy punkt wzoru ma swoje artykuły', () => {
    expect(SECTION_ARTICLES).toHaveLength(procedureText(O).sections.length)
  })
  it('pokazuje tylko zmieniony ustęp; inny podział wierszy to nie zmiana', () => {
    const c = procedureChanges([unit('49', A49, '1900-01-01', '2027-01-31'), unit('49', A49_NEW, '2027-02-01')])
    expect(c).toHaveLength(1)
    expect(c[0].added).toEqual(['1. Przechowują przez okres 10 lat, licząc od dnia zakończenia.'])
    expect(c[0].removed).toEqual(['1. Przechowują przez okres 5 lat, licząc od dnia zakończenia.'])
    expect(
      procedureChanges([
        unit('49', A49, '1900-01-01', '2027-01-31'),
        unit('49', A49.replace('od\ndnia', 'od dnia'), '2027-02-01'),
      ]),
    ).toEqual([])
  })
  it('artykuł spoza procedury nie daje nowej wersji', () => {
    expect(procedureChanges([unit('129f', 'a', '1900-01-01', '2027-01-01'), unit('129f', 'b', '2027-01-02')])).toEqual(
      [],
    )
  })
  it('nowe brzmienie trafia do właściwego punktu, uchylony artykuł jest opisany', () => {
    const c = procedureChanges([unit('49', A49, '1900-01-01', '2027-01-31'), unit('49', A49_NEW, '2027-02-01')])
    const doc = buildProcedure(O, c)
    expect(doc.sections[6].p.join('\n')).toContain('10 lat')
    expect(doc.sections[5].p).toEqual(procedureText(O).sections[5].p)
    expect(doc.sections[0].p.at(-1)).toContain('01.02.2027')
    expect(doc.sections[0].p[1]).toContain('02.02.2027')
    const gone = buildProcedure(O, procedureChanges([unit('49', A49, '1900-01-01', '2027-01-31')]))
    expect(gone.sections[6].p.at(-1)).toContain('skreślono')
    expect(lawKey(c)).toMatch(new RegExp(`^${PROCEDURE_LAW_DATE}\\|49:[0-9a-f]{12}$`))
  })
  it('„[stare] <nowe>” w tekście Sejmu: nowe dopiero od wejścia w życie, ponowna publikacja nie zmienia klucza', () => {
    const marked = unit('49', 'Art. 49. 1. Przez [5 lat] <10 lat>.\n<2. Nowy ustęp.>')
    expect(procedureChanges([marked])).toEqual([])
    const c = procedureChanges([marked], '2027-01-11')
    expect(c).toMatchObject([
      { date: '2027-01-11', added: ['1. Przez 10 lat.', '2. Nowy ustęp.'], removed: ['1. Przez 5 lat.'] },
    ])
    const clean = [
      { ...marked, valid_to: '2027-01-19' },
      unit('49', 'Art. 49. 1. Przez 10 lat.\n2. Nowy ustęp.', '2027-01-20'),
    ]
    expect(lawKey(procedureChanges(clean))).toBe(lawKey(c))
    const pending = [{ date: '2027-01-01' }, { date: '2027-01-11' }]
    expect(allEffectiveFrom(pending, '2027-01-10')).toBeNull()
    expect(allEffectiveFrom(pending, '2027-01-11')).toBe('2027-01-11')
    expect(allEffectiveFrom([], '2027-01-11')).toBeNull()
  })
  it('nowa nazwa oddziałów banków w art. 89 (11.01.2027) nie zmienia procedury biura', () => {
    const a89 = unit('89', 'Art. 89. 1. Z wyłączeniem [oddziałów banków zagranicznych] <oddziałów z państw trzecich>.')
    expect(procedureChanges([a89], '2027-01-11')).toEqual([])
  })
  it('styczniowe nowelizacje są opisane, nieznana czeka na porównanie', () => {
    const u = upcomingChanges([
      { id: 'DU/2026/875', date: '2027-01-01' },
      { id: 'DU/2027/1', date: '2027-03-01' },
    ])
    expect(u[0].note).toContain('Nie zmienia procedury')
    expect(u[1].note).toContain('MiSK porówna')
  })
})

describe('powiadomienie biur', () => {
  beforeEach(() => {
    for (const d of [main, law]) for (const k of Object.keys(d)) delete d[k]
    mails.length = 0
    law.law_acts = [{ eli: AML_ACT, pending_changes: [], synced_at: null }]
    law.law_units = [
      unit('50', 'Art. 50. 1. Procedura.'),
      unit('49', A49, '1900-01-01', '2027-01-31'),
      unit('49', A49_NEW, '2027-02-01'),
    ]
    main.aml_office_settings = [
      { office_key: 'biuro', procedure_adopted_at: '2026-12-30' },
      { office_key: 'bez', procedure_adopted_at: null },
    ]
    main.company_users = [
      { company_id: 'biuro', role: 'accountant', users: { id: 'u1', email: 'a@x.pl' }, companies: { is_demo: false } },
      { company_id: 'biuro', role: 'employee', users: { id: 'u2', email: 'b@x.pl' }, companies: { is_demo: false } },
    ]
  })
  it.skipIf(IS_UA)('raz na zmianę, tylko biuro z przyjętą procedurą i tylko osoby od AML', async () => {
    expect(await notifyProcedureOffices()).toEqual({ changed: 1, offices: 1, emails: 1 })
    expect(mails).toEqual(['a@x.pl'])
    expect(main.client_notifications).toHaveLength(1)
    expect(await notifyProcedureOffices()).toMatchObject({ offices: 0 })
  })
  it('biuro, które już zatwierdziło tę wersję, nie dostaje nic', async () => {
    main.aml_procedures = [
      { office_key: 'biuro', version: 1, law_key: lawKey(procedureChanges(law.law_units as never)) },
    ]
    expect(await notifyProcedureOffices()).toMatchObject({ offices: 0 })
  })
  it.skipIf(IS_UA)('brak ustawy w kompendium to błąd, nie „uchylone przepisy”', async () => {
    law.law_units = []
    await expect(notifyProcedureOffices()).rejects.toThrow('kompendium')
    expect(mails).toEqual([])
  })
})
