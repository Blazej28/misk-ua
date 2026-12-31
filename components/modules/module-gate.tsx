'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Briefcase, Eye, Info, Loader2, Lock, PowerOff } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { hasOfficePanel, isOfficeOnlyPath } from '@/lib/auth/office-paths'
import { moduleOn, refreshCompanyAccess, useCompanyAccess } from '@/lib/use-company-access'
import { MODULE_PARENT, moduleForPath, moduleLabel, type ModuleKey } from '@/lib/modules'
import { saveModule } from '@/lib/modules/toggle-client'
import { isTeamAdminRole } from '@/lib/team'
import { useToast } from '@/components/ui/use-toast'
import { isCompanyAccountantRole, isOwnerToolPath } from '@/lib/auth/accountant-hidden'
import { AskForModuleDialog, canAskForModule } from '@/components/modules/module-requests'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  accountingScope,
  cleanScopeOn,
  companyFormSummary,
  scopeForPath,
  SCOPE_SECTIONS,
  type ScopeKey,
} from '@/lib/tax-forms'

const SCOPE_TEXT = Object.fromEntries(SCOPE_SECTIONS.map(x => [x.key, x.reason])) as Record<ScopeKey, string>

/** Przycisk, który włącza od razu w okienku; po zapisie ekran pod spodem otwiera się sam. */
function EnableButton({
  label,
  done,
  variant,
  save,
}: {
  label: string
  done: string
  variant?: 'outline'
  save: () => Promise<unknown>
}) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const run = async () => {
    setSaving(true)
    try {
      await save()
      toast({ title: done })
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }
  return (
    <Button size="sm" variant={variant} onClick={run} disabled={saving}>
      {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {label}
    </Button>
  )
}

/** Dział księgowości włączony w menu mimo formy firmy (to samo co przełącznik w Ustawieniach programu). */
async function saveScope(companyId: string, on: ScopeKey[]) {
  const r = await fetch('/api/company-scope-sections', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId, on }),
  })
  const d = await r.json().catch(() => null)
  if (!r.ok || !d?.success) throw new Error(d?.error || 'Nie udało się zapisać')
  refreshCompanyAccess(companyId)
}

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
  const canEditScope =
    !!access && (access.isSuperAdmin || isTeamAdminRole(access.role) || isCompanyAccountantRole(access.role))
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
              {canEditScope && (
                <EnableButton
                  label="Włącz w menu"
                  done="Włączono w menu"
                  variant="outline"
                  save={() => saveScope(activeCompany.id, [...new Set([...cleanScopeOn(access?.scopeOn), need])])}
                />
              )}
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
  const { currentUser } = useAuth()
  if (currentUser && isOfficeOnlyPath(pathname ?? '') && !hasOfficePanel(currentUser)) return <OfficeOnlyNotice />
  return <CompanyModuleGate>{children}</CompanyModuleGate>
}

/** Ekran panelu biura otwarty przez właściciela lub pracownika firmy (np. z zakładki albo linku od księgowej). */
function OfficeOnlyNotice() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card>
        <CardContent className="flex items-start gap-4 p-6">
          <div className="rounded-xl bg-muted p-2.5">
            <Briefcase className="h-5 w-5 text-muted-foreground" />
          </div>
          <div className="space-y-2">
            <p className="font-semibold">Ten ekran jest dla biura rachunkowego</p>
            <p className="text-sm text-muted-foreground">
              Tu księgowa widzi terminy i sprawy wszystkich swoich klientów naraz. Twoje terminy podatkowe, ZUS i
              dokumenty firmy znajdziesz na pulpicie firmy.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/client">Przejdź do pulpitu firmy</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/client/my-accountants">Moja księgowa</Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function CompanyModuleGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { activeCompany } = useApp()
  const module = moduleForPath(pathname ?? '')
  const ownerTool = isOwnerToolPath(pathname ?? '')
  const access = useCompanyAccess(module || ownerTool ? activeCompany?.id : null)
  // Wejście z linku: ekran czeka na informację o modułach, inaczej wyłączony moduł zdążyłby zapytać serwer
  // i pokazać błąd obok okienka. Gdy odpowiedź nie przychodzi, ekran i tak się otwiera.
  const [waited, setWaited] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 3000)
    return () => clearTimeout(t)
  }, [])
  if (module && activeCompany && !access && !waited)
    return (
      <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </p>
    )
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
                W firmie {activeCompany?.name ?? ''} ten moduł jest dla Ciebie wyłączony. Dostęp nadaje właściciel albo
                administrator firmy w „Dostępach firmy”.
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

  const canEdit = !!activeCompany && !!access && (access.isSuperAdmin || access.role === 'company_owner')
  const parent: ModuleKey | undefined = MODULE_PARENT[module]
  const parentOff = parent && !moduleOn(access, parent) ? parent : null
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
              W firmie {activeCompany?.name ?? ''} ten moduł nie jest używany. Dane nie zostały usunięte – wrócą po
              ponownym włączeniu modułu.
            </p>
            {canEdit && parentOff && (
              <p className="text-sm text-muted-foreground">Razem z nim włączy się moduł „{moduleLabel(parentOff)}”.</p>
            )}
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <EnableButton
                  label="Włącz moduł"
                  done={`Włączono: ${moduleLabel(module)}`}
                  save={() => saveModule(activeCompany!.id, module, true)}
                />
                <Button asChild size="sm" variant="outline">
                  <Link href="/settings/program#moduly">Zobacz wszystkie moduły</Link>
                </Button>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Włączyć go może właściciel firmy w Ustawieniach programu.
                </p>
                {activeCompany && canAskForModule(access) && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setAsking(true)}>
                      Poproś szefa
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link href="/settings/program#popros">Zobacz, jak działa</Link>
                    </Button>
                    <AskForModuleDialog
                      companyId={activeCompany.id}
                      moduleKey={asking ? module : null}
                      onClose={() => setAsking(false)}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
