import { Suspense } from 'react'
import { TimesheetsScreen } from '@/components/hr/timesheets/timesheets-screen'

/** Kadry → Listy godzin (brygadziści): wypełnianie, zatwierdzanie i przyjmowanie list godzin grup pracowników. */
export default function TimesheetsListsPage() {
  return (
    <Suspense>
      <TimesheetsScreen />
    </Suspense>
  )
}
