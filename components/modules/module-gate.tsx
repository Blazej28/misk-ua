'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Eye, Info, Lock, PowerOff } from 'lucide-react'
import { useApp } from '@/lib/context'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { moduleForPath, moduleLabel } from '@/lib/modules'
import { isCompanyAccountantRole, isOwnerToolPath } from '@/lib/auth/accountant-hidden'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { accountingScope, companyFormSummary, scopeForPath, SCOPE_SECTIONS, type ScopeKey } from '@/lib/tax-forms'

const SCOPE_TEXT = Object.fromEntries(SCOPE_SECTIONS.map(x => [x.key, x.reason])) as Record<ScopeKey, string>

/**
 * Strona księgowości, która nie pasuje do formy prawnej / opodatkowania firmy (np. bilans dla JDG).
 * Nic nie blokujemy na sztywno: księgowa może wejść mimo to.
 */
function ScopeGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { activeCompany } = useApp()
  const [force, setForce] = useState<string | null>(null)
  const need = scopeForPath(pathname ?? '')
  const access = useCompanyAccess(need ? activeCompany?.id : null)
  const scope = accountingScope(activeCompany, access?.scopeOn)
  if (!need || !activeCompany || scope[need] || force === `${activeCompany.id}:${pathname}`) return <>{children}</>
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card>
        <CardContent className="flex items-start gap-4 p-6">
          <div className="rounded-xl bg-muted p-2.5">
            <Info className="h-5 w-5 text-muted-foreground" />
          </div>
          <div className="space-y-2">
            <p className="font-semibold">Ten moduł nie dotyczy firmy {activeCompany.name}</p>
            <p className="text-sm text-muted-foreground">
              Forma firmy: {companyFormSummary(activeCompany)}. {SCOPE_TEXT[need]}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/companies">Zmień formę w „Moi klienci”</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/settings/program#forma-firmy">Włącz w menu</Link>
              </Button>
              <Button size="sm" variant="outline" onClick={() => setForce(`${activeCompany.id}:${pathname}`)}>
                Pokaż mimo to
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * Strona modułu wyłączonego w wybranej firmie (np. wejście z zakładki albo starego linku)
 * pokazuje informację zamiast treści. Serwer i tak odrzuca zapytania tego modułu.
 */
export function ModuleGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { activeCompany } = useApp()
  const module = moduleForPath(pathname ?? '')
  const ownerTool = isOwnerToolPath(pathname ?? '')
  const access = useCompanyAccess(module || ownerTool ? activeCompany?.id : null)
  // Księgowa w firmie klienta: moduły użytkowe właściciela są dla niej zamknięte (serwer też odmawia)
  if (ownerTool && access && !access.isSuperAdmin && isCompanyAccountantRole(access.role)) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card>
          <CardContent className="flex items-start gap-4 p-6">
            <div className="rounded-xl bg-muted p-2.5">
              <Info className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="space-y-2">
              <p className="font-semibold">Це інструмент власника фірми</p>
              <p className="text-sm text-muted-foreground">
                Пропозиції, прайс-лист, працівники на будовах, протоколісти та зберігання шин фірми{' '}
                {activeCompany?.name ?? ''} доступні власнику та його команді. Бухгалтер їх не бачить.
              </p>
              <Button asChild size="sm" variant="outline">
                <Link href="/invoices">Назад до рахунків</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }
  // Moduł wyłączony tylko tej osobie (Dostępy firmy → Zmień uprawnienia → Moduły)
  const personal = module ? access?.personalModules?.[module] : undefined
  if (module && personal === 'none' && !access?.isSuperAdmin) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card>
          <CardContent className="flex items-start gap-4 p-6">
            <div className="rounded-xl bg-muted p-2.5">
              <Lock className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="space-y-2">
              <p className="font-semibold">Nie masz dostępu do modułu „{moduleLabel(module)}”</p>
              <p className="text-sm text-muted-foreground">
                W firmie {activeCompany?.name ?? ''} ten moduł jest dla Ciebie wyłączony. Dostęp nadaje właściciel albo administrator
                firmy w „Dostępach firmy”.
              </p>
              <Button asChild size="sm" variant="outline">
                <Link href="/client/my-accountants">Zobacz moje dostępy</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }
  if (!module || moduleOn(access, module)) {
    if (module && personal === 'view') {
      return (
        <ScopeGate>
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
            <Eye className="h-4 w-4 shrink-0" />
            Masz tylko podgląd modułu „{moduleLabel(module)}” – zmian nie zapiszesz.
          </div>
          {children}
        </ScopeGate>
      )
    }
    return <ScopeGate>{children}</ScopeGate>
  }

  const canEdit = !!access && (access.isSuperAdmin || access.role === 'company_owner')
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card>
        <CardContent className="flex items-start gap-4 p-6">
          <div className="rounded-xl bg-muted p-2.5">
            <PowerOff className="h-5 w-5 text-muted-foreground" />
          </div>
          <div className="space-y-2">
            <p className="font-semibold">Moduł „{moduleLabel(module)}” jest wyłączony</p>
            <p className="text-sm text-muted-foreground">
              W firmie {activeCompany?.name ?? ''} ten moduł nie jest używany. Dane nie zostały usunięte – wrócą po ponownym
              włączeniu modułu.
            </p>
            {canEdit ? (
              <Button asChild size="sm">
                <Link href="/settings/program#moduly">Włącz w Ustawieniach programu</Link>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">Włączyć go może właściciel firmy w Ustawieniach programu.</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
