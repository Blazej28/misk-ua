'use client'

import { useMemo, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { MODULES, type ModuleKey } from '@/lib/modules'
import { findModules, flatText } from '@/lib/modules/catalog'
import { isAccountantHiddenModule, isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { setHiddenInMyMenu } from '@/lib/modules/toggle-client'
import type { MyCompanyAccess } from '@/lib/use-company-access'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'

/**
 * „Moduły w moim menu”: każda osoba (także księgowa i pracownik) chowa u siebie moduły, których nie potrzebuje.
 * To tylko wygląd menu – moduł działa dalej dla firmy i dla tej osoby (zostaje w „Więcej” i pod linkiem).
 */
export function MyMenuModules({ companyId, access }: { companyId: string; access: MyCompanyAccess }) {
  const { toast } = useToast()
  const [saving, setSaving] = useState<ModuleKey | null>(null)
  const [query, setQuery] = useState('')
  const [local, setLocal] = useState<Partial<Record<ModuleKey, boolean>>>({})
  const hidden = (k: ModuleKey) => local[k] ?? (access.hiddenModules ?? []).includes(k)
  const accountant = isCompanyAccountantRole(access.role)

  const list = useMemo(() => {
    const mine = MODULES.filter(
      m =>
        m.key !== 'app_footer' && access.modules?.[m.key] !== false && !(accountant && isAccountantHiddenModule(m.key)),
    )
    const q = flatText(query).trim()
    if (!q) return mine
    const byWords = new Set(findModules(query))
    return mine.filter(m => byWords.has(m.key) || flatText(`${m.label} ${m.hint}`).includes(` ${q}`))
  }, [query, access.modules, accountant])

  const toggle = async (key: ModuleKey, show: boolean) => {
    setSaving(key)
    setLocal(l => ({ ...l, [key]: !show }))
    try {
      await setHiddenInMyMenu(companyId, key, !show)
    } catch (e) {
      setLocal(l => ({ ...l, [key]: show }))
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(null)
    }
  }

  return (
    <Card>
      <CardContent className="p-0">
        <div className="border-b px-4 py-3 sm:px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Szukaj modułu"
              aria-label="Szukaj modułu w moim menu"
              className="pl-8"
            />
          </div>
        </div>
        <div className="divide-y">
          {list.map(m => (
            <label
              key={m.key}
              htmlFor={`my-module-${m.key}`}
              className="flex cursor-pointer items-center justify-between gap-4 px-4 py-2.5 sm:px-6"
            >
              <span>
                <span className="block font-medium">{m.label}</span>
                {m.key === 'si_msk' && (
                  <span className="block text-xs text-muted-foreground">Chowa też ikonę MiSKi w rogu ekranu</span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {saving === m.key && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                <span className="text-xs text-muted-foreground">{hidden(m.key) ? 'ukryty' : 'w menu'}</span>
                <Switch
                  id={`my-module-${m.key}`}
                  checked={!hidden(m.key)}
                  disabled={saving !== null}
                  onCheckedChange={v => toggle(m.key, v)}
                  aria-label={`${m.label} w moim menu`}
                />
              </span>
            </label>
          ))}
          {list.length === 0 && (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-6">Nie ma pasującego modułu.</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
