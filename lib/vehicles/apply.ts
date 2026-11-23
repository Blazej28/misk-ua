import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Wymiana oleju i przegląd aktualizują kartotekę auta (ostatnia wymiana, termin przeglądu) i zerują przypomnienia.
 */
export async function applyServiceEvent(
  vehicleId: string,
  e: { kind: string; event_date: string; odometer: number | null },
  nextInspection: string | null,
) {
  const supabase = createServiceRoleClient()
  if (e.kind === 'oil') {
    const { data: v } = await supabase.from('vehicles').select('last_oil_change_date').eq('id', vehicleId).single()
    // Starszy wpis (dopisany wstecz) nie cofa ostatniej wymiany
    if (v?.last_oil_change_date && v.last_oil_change_date > e.event_date) return
    await supabase
      .from('vehicles')
      .update({ last_oil_change_date: e.event_date, last_oil_change_km: e.odometer, oil_reminder_sent_at: null, updated_at: new Date().toISOString() })
      .eq('id', vehicleId)
  }
  if (e.kind === 'inspection' && nextInspection && /^\d{4}-\d{2}-\d{2}$/.test(nextInspection)) {
    await supabase
      .from('vehicles')
      .update({ inspection_due_date: nextInspection, inspection_reminder_month_sent_at: null, inspection_reminder_week_sent_at: null, updated_at: new Date().toISOString() })
      .eq('id', vehicleId)
  }
}
