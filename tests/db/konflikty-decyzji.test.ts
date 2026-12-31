import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { randomUUID } from 'node:crypto'
import { DB_URL, pool } from './helpers'

// Silnik uczenia, etap D (migracja 407): konflikty decyzji i dziennik dostępu – tylko dopisywanie, reguły w bazie.
describe.skipIf(!DB_URL)('konflikty decyzji i dziennik dostępu', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const ev = (key: string, action: string, extra: Record<string, string | null> = {}) =>
    db.query(
      `insert into accounting_conflict_events (conflict_key, area, action, resolution, chosen_decision, condition, note, actor, actor_role)
       values ($1, 'vat', $2, $3, $4, $5, $6, $7, $8)`,
      [
        key,
        action,
        extra.resolution ?? null,
        extra.chosen ?? null,
        extra.condition ?? null,
        extra.note ?? null,
        extra.actor ?? 'admin-1',
        extra.role ?? 'administrator',
      ],
    )

  it('wykrycie raz, rozstrzyga specjalista z uzasadnieniem, ponowne otwarcie z powodem', async () => {
    const key = `vat|R-${randomUUID()}|x`
    await expect(ev(key, 'uwaga', { note: 'pierwsza uwaga' })).rejects.toThrow(/wykrycie/)
    await ev(key, 'wykryty')
    await expect(ev(key, 'wykryty')).rejects.toThrow()
    await ev(key, 'uwaga', { note: 'sprawdzić politykę' })
    await expect(
      ev(key, 'rozstrzygniety', { resolution: 'jedna_poprawna', chosen: 'zatwierdz', note: 'zgodnie z art. 86' }),
    ).rejects.toThrow(/specjalista/)
    await expect(
      ev(key, 'rozstrzygniety', { resolution: 'jedna_poprawna', note: 'zgodnie z art. 86', role: 'specjalista' }),
    ).rejects.toThrow(/która decyzja/)
    await expect(
      ev(key, 'rozstrzygniety', { resolution: 'rozne_konteksty', note: 'różne polityki firm', role: 'specjalista' }),
    ).rejects.toThrow(/warunek/)
    await ev(key, 'rozstrzygniety', {
      resolution: 'rozne_konteksty',
      condition: 'firma z proporcją VAT',
      note: 'obie poprawne w swoich kontekstach',
      role: 'specjalista',
      actor: 'specjalista: Anna',
    })
    await expect(
      ev(key, 'rozstrzygniety', { resolution: 'zmiana_prawa', note: 'zmiana od 2027', role: 'specjalista' }),
    ).rejects.toThrow(/już rozstrzygnięty/)
    await expect(ev(key, 'ponownie_otwarty', { note: 'krótko' })).rejects.toThrow(/powód/)
    await ev(key, 'ponownie_otwarty', { note: 'nowa interpretacja MF z 2027' })
    await expect(db.query('delete from accounting_conflict_events where conflict_key = $1', [key])).rejects.toThrow()
    await expect(
      db.query("update accounting_conflict_events set note = 'x' where conflict_key = $1", [key]),
    ).rejects.toThrow()
  })

  it('dziennik dostępu: tylko dopisywanie', async () => {
    const t = `test-${randomUUID()}`
    await db.query(
      "insert into accounting_intel_access_log (actor, action, target) values ('admin-1', 'podglad', $1)",
      [t],
    )
    await expect(db.query('delete from accounting_intel_access_log where target = $1', [t])).rejects.toThrow()
    await expect(
      db.query("update accounting_intel_access_log set actor = 'x' where target = $1", [t]),
    ).rejects.toThrow()
  })
})
