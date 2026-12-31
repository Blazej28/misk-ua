import { describe, expect, it } from 'vitest'
import { groupEntries, parseConflict, rowChanges, type ActivityRow } from '@/lib/activity-log/core'

const row = (p: Partial<ActivityRow>): ActivityRow => ({
  id: 1,
  company_id: 'c1',
  actor: 'u1',
  op_id: 'op1',
  table_name: 'sales_invoices',
  row_key: 'inv1',
  parent_key: null,
  action: 'UPDATE',
  record_label: 'FV 1/12/2026',
  page: null,
  old_data: { due_date: '2026-12-10' },
  new_data: { due_date: '2026-12-20' },
  undoable: true,
  undo_block: null,
  undone_at: null,
  created_at: '2026-12-11T22:00:00Z',
  ...p,
})

describe('historia działań – grupowanie', () => {
  it('autozapisy tego samego rekordu w 5 minut łączą się w jeden wpis „Cofnij”', () => {
    const rows = [
      row({ id: 3, op_id: 'op3', created_at: '2026-12-11T22:04:00Z' }),
      row({ id: 2, op_id: 'op2', created_at: '2026-12-11T22:02:00Z' }),
      row({ id: 1, op_id: 'op1', created_at: '2026-12-11T21:40:00Z' }),
    ]
    const e = groupEntries(rows)
    expect(e).toHaveLength(2)
    expect(e[0].ops).toEqual(['op3', 'op2'])
    expect(e[0].label).toContain('FV 1/12/2026')
    expect(e[0].label).toContain('строк оплати')
  })

  it('pozycje faktury w tej samej operacji należą do faktury', () => {
    const rows = [
      row({
        id: 2,
        table_name: 'sales_invoice_items',
        row_key: 'it1',
        parent_key: 'inv1',
        action: 'INSERT',
        record_label: 'Usługa',
      }),
      row({ id: 1 }),
    ]
    const e = groupEntries(rows)
    expect(e).toHaveLength(1)
    expect(e[0].label).toContain('Рахунок продажу')
  })

  it('niecofalna zmiana blokuje wpis', () => {
    const e = groupEntries([row({ undoable: false, undo_block: 'Виписаний …' })])
    expect(e[0].undoable).toBe(false)
    expect(e[0].block).toContain('Виписаний')
  })

  it('szczegóły zmian: było → jest', () => {
    expect(rowChanges(row({}))).toEqual([{ field: 'строк оплати', before: '2026-12-10', after: '2026-12-20' }])
  })

  it('konflikt z bazy', () => {
    expect(parseConflict('Błąd: MISK_CONFLICT|Anna Nowak|2026-12-11T22:41:00Z')).toEqual({
      who: 'Anna Nowak',
      at: '2026-12-11T22:41:00Z',
    })
    expect(parseConflict('inny błąd')).toBeNull()
  })
})

describe('historia działań – filtry, CSV i przywracanie', () => {
  it('każdy rodzaj rekordu z historii ma swój obszar w filtrze „Gdzie”', async () => {
    const { AL_AREAS, AL_TABLE } = await import('@/lib/activity-log/texts')
    const inAreas = new Set(AL_AREAS.flatMap(a => a.tables))
    expect(Object.keys(AL_TABLE).filter(t => !inAreas.has(t))).toEqual([])
  })

  it('odpowiedzi o firmach powiązanych widzi w historii tylko właściciel, listę – osoba z finansami', async () => {
    const { hiddenHistoryTables } = await import('@/lib/activity-log/core')
    const hidden = hiddenHistoryTables(['finance'])
    expect(hidden).toContain('related_party_checks')
    expect(hidden).not.toContain('ryczalt_related_parties')
    expect(hiddenHistoryTables([])).toContain('ryczalt_related_parties')
  })

  it('link do ekranu tylko dla ścieżek wewnątrz aplikacji', async () => {
    const { pageHref } = await import('@/lib/activity-log/core')
    expect(pageHref('/invoices/sales/1')).toBe('/invoices/sales/1')
    expect(pageHref('//evil.example')).toBeNull()
    expect(pageHref('https://evil.example')).toBeNull()
    expect(pageHref('/api/historia')).toBeNull()
    expect(pageHref(null)).toBeNull()
  })

  it('CSV: średnik, BOM, było → jest i kto przywrócił', async () => {
    const { historyCsv } = await import('@/lib/activity-log/core')
    const csv = historyCsv(
      [
        row({ undone_at: '2026-12-12T10:00:00Z', undone_by: 'owner', record_label: 'FV; 1' }),
        row({ id: 2, action: 'DELETE', table_name: 'documents', old_data: { name: 'umowa.pdf' }, new_data: null }),
      ],
      { u1: 'Anna Nowak', owner: 'Jan Właściciel' },
      iso => iso.slice(0, 10),
    )
    expect(csv.startsWith('﻿')).toBe(true)
    const lines = csv.trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain('Anna Nowak;змінено;Рахунок')
    expect(lines[1]).toContain('строк оплати: 2026-12-10 → 2026-12-20')
    expect(lines[1]).toContain('Jan Właściciel, 2026-12-12')
    expect(lines[2]).toContain('видалено;Документ')
    expect(lines[2]).toContain('назва: umowa.pdf')
  })

  it('wpis zapamiętuje, kto cofnął / przywrócił', () => {
    const [e] = groupEntries([row({ undone_at: '2026-12-12T10:00:00Z', undone_by: 'owner' })], false)
    expect(e.undone).toBe(true)
    expect(e.undoneBy).toBe('owner')
  })
})
