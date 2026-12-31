import { Badge } from '@/components/ui/badge'
import { approvalShortLabel, type ApprovalStatus } from '@/lib/approvals/core'

const CLS: Record<ApprovalStatus, string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  approved: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300',
  rejected: 'border-red-300 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300',
}

/** Znaczek akceptacji na liście faktur (bez ścieżki = nic). Liczba etapów nieznana na liście: „Akceptacja N”. */
export function ApprovalBadge({ status, step }: { status?: string | null; step?: number | null }) {
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') return null
  const label =
    status === 'pending' ? `Do akceptacji${step ? ` (etap ${step + 1})` : ''}` : approvalShortLabel(status, step, 1)
  return (
    <Badge variant="outline" className={`text-[11px] font-normal ${CLS[status]}`}>
      {label}
    </Badge>
  )
}
