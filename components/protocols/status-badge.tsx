import { Badge } from '@/components/ui/badge'
import { SITE_PROTOCOL_STATUS_LABEL, type SiteProtocolStatus } from '@/lib/invoicing/site-protocols'

export function SiteProtocolStatusBadge({ status, invoiced }: { status: SiteProtocolStatus; invoiced?: boolean }) {
  if (invoiced) return <Badge className="bg-emerald-700 hover:bg-emerald-800">Zafakturowany</Badge>
  const variant =
    status === 'approved'
      ? 'default'
      : status === 'rejected'
        ? 'destructive'
        : status === 'submitted'
          ? 'outline'
          : 'secondary'
  return <Badge variant={variant}>{SITE_PROTOCOL_STATUS_LABEL[status]}</Badge>
}
