'use client'

import { useApp } from '@/lib/context'
import { useModuleEnabled } from '@/lib/use-company-access'
import type { ModuleKey } from '@/lib/modules'

/** Pokazuje zawartość tylko, gdy moduł dodatkowy jest włączony w firmie (domyślnie: wybranej). */
export function ModuleOnly({
  module,
  companyId,
  children,
}: {
  module: ModuleKey
  companyId?: string | null
  children: React.ReactNode
}) {
  const { activeCompany } = useApp()
  const on = useModuleEnabled(companyId ?? activeCompany?.id, module)
  return on ? <>{children}</> : null
}
