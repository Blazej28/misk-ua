'use client'

import { useState } from 'react'
import { AlertTriangle, Briefcase, Info, Users } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { HR_SPLIT_TEXTS as T } from '@/lib/hr-split-texts'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  ACCOUNTANT_HR_MODES,
  accountantHrMode,
  splitMembers,
  togglePermission,
  withAccountantHrMode,
  type AccountantHrMode,
  type SplitMember,
} from '@/lib/hr-split'
import type { Permission } from '@/lib/team'

/**
 * Dostępy firmy → zakładka „Kadry i księgowość”: właściciel decyduje, czy biuro rachunkowe widzi kadry
 * i czy kadrowa (np. z innego biura) widzi coś poza Kadrami i płacami. Zapis przez onSave (PATCH członka).
 */
export function HrSplit<M extends SplitMember>({
  members,
  canEdit,
  onSave,
}: {
  members: M[]
  canEdit: (m: M) => boolean
  onSave: (m: M, permissions: Permission[]) => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const { accountants, hrPeople, conflict, noPayroll } = splitMembers(members)

  const save = async (m: M, permissions: Permission[]) => {
    setBusy(m.id)
    try {
      await onSave(m, permissions)
    } finally {
      setBusy(null)
    }
  }
  const toggle = (m: M, key: Permission, on: boolean) => save(m, togglePermission(m.permissions, key, on))

  const accountantRow = (m: M) => {
    const editable = canEdit(m)
    const mode = accountantHrMode(m.permissions)
    return (
      <div key={m.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="font-medium">
            {m.name} {m.is_me && <span className="text-xs text-muted-foreground">{T.me}</span>}
          </div>
          <div className="text-xs text-muted-foreground">{T.accountantModeHints[mode]}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-sm" title={editable ? undefined : T.ownerOnly}>
          <span>{T.accountantHr}:</span>
          <Select
            value={mode}
            disabled={!editable || busy === m.id}
            onValueChange={v => save(m, withAccountantHrMode(m.permissions, v as AccountantHrMode))}
          >
            <SelectTrigger className="h-8 w-auto min-w-[240px] text-xs" aria-label={`${T.accountantHr}: ${m.name}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACCOUNTANT_HR_MODES.map(k => (
                <SelectItem key={k} value={k}>
                  {T.accountantModes[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    )
  }

  const row = (m: M, key: Permission, label: string, hint: string) => {
    const editable = canEdit(m)
    return (
      <div key={m.id} className="flex items-start justify-between gap-4 py-3">
        <div className="min-w-0">
          <div className="font-medium">
            {m.name} {m.is_me && <span className="text-xs text-muted-foreground">{T.me}</span>}
          </div>
          <div className="text-xs text-muted-foreground">{hint}</div>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm" title={editable ? undefined : T.ownerOnly}>
          <span>{label}</span>
          <Switch
            checked={m.permissions.includes(key)}
            disabled={!editable || busy === m.id}
            onCheckedChange={c => toggle(m, key, c === true)}
            aria-label={`${label}: ${m.name}`}
          />
        </label>
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Users className="h-5 w-5" /> {T.cardTitle}
        </CardTitle>
        <CardDescription>{T.cardDesc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {conflict && (
          <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{T.conflict(hrPeople.map(h => h.name).join(', '))}</span>
          </div>
        )}
        {noPayroll && (
          <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{T.noPayroll}</span>
          </div>
        )}

        <section>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Briefcase className="h-4 w-4" /> {T.accountantsTitle}
          </h3>
          {accountants.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">{T.accountantsEmpty}</p>
          ) : (
            <div className="divide-y">{accountants.map(accountantRow)}</div>
          )}
        </section>

        <section>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Users className="h-4 w-4" /> {T.hrTitle}
          </h3>
          {hrPeople.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">{T.hrEmpty}</p>
          ) : (
            <div className="divide-y">{hrPeople.map(m => row(m, 'documents', T.hrDocs, T.hrDocsHint))}</div>
          )}
        </section>

        <p className="flex gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {T.docsTip} {T.hrPrivacy}
          </span>
        </p>
      </CardContent>
    </Card>
  )
}
