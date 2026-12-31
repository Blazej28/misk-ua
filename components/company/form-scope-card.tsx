'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'
import { refreshCompanyAccess, useCompanyAccess } from '@/lib/use-company-access'
import { isTeamAdminRole } from '@/lib/team'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { autoAccountingScope, cleanScopeOn, companyFormSummary, SCOPE_SECTIONS, type ScopeKey } from '@/lib/tax-forms'
import type { Company } from '@/lib/types'

/**
 * Ustawienia programu → „Księgowość wg formy firmy”: które działy księgowości menu pokazuje.
 * Działy, które nie dotyczą formy prawnej, opodatkowania albo VAT firmy, nie pokazują się w menu wcale.
 * Tu można je włączyć ręcznie („Pokaż w menu”), np. gdy firma zmieniła formę.
 */
export function FormScopeCard({ company }: { company: Company }) {
  const { toast } = useToast()
  const access = useCompanyAccess(company.id)
  const [saving, setSaving] = useState<ScopeKey | null>(null)
  const auto = autoAccountingScope(company)
  const manual = cleanScopeOn(access?.scopeOn)
  const canEdit =
    !!access && (access.isSuperAdmin || isTeamAdminRole(access.role) || isCompanyAccountantRole(access.role))
  const shown = SCOPE_SECTIONS.filter(s => auto[s.key])
  const other = SCOPE_SECTIONS.filter(s => !auto[s.key])

  const toggle = async (key: ScopeKey, label: string, on: boolean) => {
    const next = on ? [...manual, key] : manual.filter(k => k !== key)
    setSaving(key)
    try {
      const res = await fetch('/api/company-scope-sections', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: company.id, on: next }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Не вдалося зберегти')
      refreshCompanyAccess(company.id)
      toast({ title: on ? `Показано в меню: ${label}` : `Приховано з меню: ${label}` })
    } catch (e) {
      toast({
        title: 'Не вдалося зберегти',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setSaving(null)
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-5">
        <p className="text-sm">
          Форма фірми: <span className="font-semibold">{companyFormSummary(company)}</span>
          {company.vat_payer === false ? ' · без ПДВ' : ''}
        </p>
        {!auto.known ? (
          <p className="text-sm text-muted-foreground">
            Організаційно-правова форма й оподаткування не вказані, тому меню показує всі розділи обліку. Вкажіть їх, і
            залишиться лише потрібне.
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                У меню – відповідає формі фірми
              </p>
              <ul className="space-y-1 text-sm">
                {shown.map(s => (
                  <li key={s.key} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                    {s.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {other.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Не стосується цієї фірми – приховано
              </p>
              <ul className="space-y-2 text-sm">
                {other.map(s => {
                  const on = manual.includes(s.key)
                  return (
                    <li key={s.key} className="flex items-start justify-between gap-3">
                      <span className={on ? '' : 'text-muted-foreground'}>{s.label}</span>
                      <span className="flex shrink-0 items-center gap-2">
                        {saving === s.key ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
                        <span className="text-xs text-muted-foreground">Показати в меню</span>
                        <Switch
                          checked={on}
                          disabled={!canEdit || saving !== null}
                          onCheckedChange={v => toggle(s.key, s.label, v)}
                          aria-label={`Показати в меню: ${s.label}`}
                        />
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Розділи добираються самі за формою фірми, оподаткуванням і ПДВ: коли зміните форму фірми, потрібні розділи
          з’являться в меню самі, а непотрібні зникнуть. Розділів, що не стосуються фірми, у меню немає. Якщо фірма
          змінила статус, а дані ще не виправлені, увімкніть розділ перемикачем «Показати в меню». Форму змінюють у{' '}
          <Link href="/companies" className="font-medium text-primary underline-offset-2 hover:underline">
            «Мої клієнти» → редагування фірми
          </Link>
          .
        </p>
      </CardContent>
    </Card>
  )
}
