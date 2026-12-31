import { UserSearch } from 'lucide-react'
import type { AgencyBrand } from '@/lib/work-agency/core'

/** Nazwa i logo agencji; pod spodem firma, która ją prowadzi i podpisuje umowy. */
export function AgencyHeading({ brand, companyId, agency }: { brand: AgencyBrand; companyId: string; agency: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {brand.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/agencja-pracy/logo?company_id=${encodeURIComponent(companyId)}&agency=${agency}&v=${brand.logo}`}
          alt=""
          className="h-10 max-w-40 rounded bg-white object-contain p-1"
        />
      ) : (
        <UserSearch className="h-6 w-6 shrink-0 text-primary" />
      )}
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold">{brand.name || 'Agencja pracy'}</h1>
        {brand.company && brand.company !== brand.name && (
          <p className="text-sm text-muted-foreground">Umowy i faktury: {brand.company}</p>
        )}
      </div>
    </div>
  )
}
