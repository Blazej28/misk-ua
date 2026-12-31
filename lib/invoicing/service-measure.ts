import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks } from '@/lib/supabase/fetch-all'
import { monthRange } from '@/lib/months'
import { countsByCompany, emptyCounts, COUNTER_KEYS, type Counts } from '@/lib/office/counters-core'
import { emptyClientTime, officeClientTime, type OfficeClientTime } from '@/lib/office/time-scope'
import { officeApprovals } from '@/lib/office/time-approvals'
import { pendingTime, type PendingTime } from '@/lib/office/time-approvals-core'
import type { SpecEvidence } from '@/lib/office/billing-spec-core'
import { billingMonths, measuredFrom, type Measured } from './service-sources'

/**
 * Ilości do zmiennych pozycji faktury biura: liczniki dokumentów klienta (funkcja office_document_counters)
 * i czas tego biura przy kliencie (lib/office/time-scope.ts) w miesiącach rozliczenia. Czas innego biura, które obsługuje
 * tego samego klienta, nie wchodzi, a czas z licznika wchodzi tylko zatwierdzony (approved); pending = miesiące, które
 * na zatwierdzenie czekają.
 */
export async function measureClientDetailed(
  clientId: string,
  months: string[],
  officeId: string,
): Promise<{
  measured: Measured
  time: OfficeClientTime
  approved: number
  pending: PendingTime[]
  evidence: SpecEvidence
}> {
  const supabase = createServiceRoleClient()
  const total: Counts = emptyCounts()
  const counters: Record<string, Counts> = {}
  // Okres kilku lat to dziesiątki miesięcy: liczymy je po 12 naraz
  for (const part of chunks(months, 12)) {
    const counted = await Promise.all(
      part.map(month => {
        const { from, to } = monthRange(month)
        return supabase.rpc('office_document_counters', { company_ids: [clientId], d_from: from, d_to: to })
      }),
    )
    counted.forEach(({ data, error }, i) => {
      if (error) throw new Error(`Liczniki dokumentów: ${error.message}`)
      const c = countsByCompany([clientId], (data ?? []) as { company_id: string; counter: string; n: number }[])[
        clientId
      ]
      counters[part[i]] = c
      for (const k of COUNTER_KEYS) total[k] += c[k]
    })
  }
  const [time, approvals] = months.length
    ? await Promise.all([
        officeClientTime(officeId, clientId, monthRange(months[0]).from, monthRange(months[months.length - 1]).to),
        officeApprovals(officeId, [clientId], months),
      ])
    : [emptyClientTime(), []]
  const approved = approvals.reduce((sum, a) => sum + a.minutes, 0)
  return {
    measured: measuredFrom(total, time.extra, time.meetings, approved),
    time,
    approved,
    pending: pendingTime(months, time.autoByMonth, approvals),
    evidence: {
      counters,
      time: time.entries,
      ...(time.unassigned > 0 ? { unassigned_minutes: time.unassigned } : {}),
      approvals: approvals.map(({ month, minutes, tracked_minutes, approved_at }) => ({
        month,
        minutes,
        tracked_minutes,
        approved_at,
      })),
    },
  }
}

export async function measureForIssue(
  clientId: string,
  issueDate: string,
  frequency: string,
  interval: number,
  officeId: string,
) {
  const months = billingMonths(issueDate, frequency, interval)
  const { measured, pending, evidence } = await measureClientDetailed(clientId, months, officeId)
  return { months, measured, pending, evidence }
}
