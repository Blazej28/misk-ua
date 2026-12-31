import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { requiredFor, workerCompliance, type RequirementRow } from '@/lib/hr/documents/compliance'
import { DRIVER_KINDS, EXTRA_KINDS } from '@/lib/hr/documents/kinds'

const reqs: RequirementRow[] = DRIVER_KINDS.map((kind, i) => ({
  id: String(i),
  position: 'Vodič',
  kind,
  title: null,
}))

describe('dokumenty kierowców', () => {
  it('są wśród dokumentów dodatkowych z ważnością', () => {
    for (const k of DRIVER_KINDS) expect(EXTRA_KINDS).toContain(k)
  })
  it.skipIf(IS_UA)('świadectwo kierowcy tylko dla obywatela spoza UE/EOG', () => {
    const ua = requiredFor({ position: 'vodič', contract_type: null, citizenship: 'UA' }, reqs).map(r => r.kind)
    const sk = requiredFor({ position: 'Vodič', contract_type: null, citizenship: 'SK' }, reqs).map(r => r.kind)
    const none = requiredFor({ position: 'Vodič', contract_type: null, citizenship: null }, reqs).map(r => r.kind)
    expect(ua).toEqual(['driver_card', 'driver_qualification', 'driver_attestation'])
    expect(sk).toEqual(['driver_card', 'driver_qualification'])
    expect(none).toEqual(['driver_card', 'driver_qualification'])
  })
  it.skipIf(IS_UA)('brak świadectwa liczy się jako brak', () => {
    const w = {
      id: 'w1',
      first_name: 'Ivan',
      last_name: 'P',
      position: 'Vodič',
      contract_type: null,
      active: true,
      citizenship: 'UA',
    }
    const c = workerCompliance(
      w,
      [
        {
          id: 'd1',
          worker_id: 'w1',
          kind: 'driver_card',
          title: null,
          valid_until: '2030-01-01',
        },
      ],
      reqs,
      '2026-12-14',
    )
    expect(c.counts.missing).toBe(2)
  })
})
