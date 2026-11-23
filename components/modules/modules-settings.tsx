'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { MODULES, type ModuleKey } from '@/lib/modules'
import { refreshCompanyAccess, type MyCompanyAccess } from '@/lib/use-company-access'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'

/**
 * Przełączniki modułów dodatkowych firmy. Zmienia Właściciel firmy albo superadmin;
 * Administrator widzi stan, ale nie może go zmienić.
 */
export function ModulesSettings({ companyId, access }: { companyId: string; access: MyCompanyAccess }) {
  const { toast } = useToast()
  const [saving, setSaving] = useState<ModuleKey | null>(null)
  const [local, setLocal] = useState<Partial<Record<ModuleKey, boolean>>>({})
  const canEdit = access.isSuperAdmin || access.role === 'company_owner'
  const isOn = (k: ModuleKey) => local[k] ?? access.modules?.[k] !== false

  const toggle = async (key: ModuleKey, on: boolean) => {
    setSaving(key)
    setLocal(l => ({ ...l, [key]: on }))
    try {
      const r = await fetch('/api/company-modules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, modules: { [key]: on } }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
      refreshCompanyAccess(companyId)
      const label = MODULES.find(m => m.key === key)?.label
      toast({ title: on ? `Włączono: ${label}` : `Wyłączono: ${label}`, description: on ? undefined : 'Dane modułu zostają w programie.' })
    } catch (e) {
      setLocal(l => ({ ...l, [key]: !on }))
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(null)
    }
  }

  return (
    <Card>
      <CardContent className="divide-y p-0">
        {MODULES.map(m => (
          <label
            key={m.key}
            htmlFor={`module-${m.key}`}
            className={`flex items-start justify-between gap-4 px-4 py-3 sm:px-6 ${canEdit ? 'cursor-pointer' : ''}`}
          >
            <div className="min-w-0">
              <p className="font-medium">{m.label}</p>
              <p className="text-sm text-muted-foreground">{m.hint}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 pt-0.5">
              {saving === m.key && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              <Switch
                id={`module-${m.key}`}
                checked={isOn(m.key)}
                disabled={!canEdit || saving !== null}
                onCheckedChange={v => toggle(m.key, v)}
                aria-label={m.label}
              />
            </div>
          </label>
        ))}
        {!canEdit && (
          <p className="px-4 py-3 text-sm text-muted-foreground sm:px-6">Moduły włącza i wyłącza tylko właściciel firmy.</p>
        )}
      </CardContent>
    </Card>
  )
}
