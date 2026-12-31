'use client'

import { useState } from 'react'
import { ChevronDown, FlaskConical } from 'lucide-react'
import { mockUsers, mockCompanyUsers, getUserCompanies } from '@/lib/mock-data'
import { cn } from '@/lib/utils'

const ACCOUNTANT_ROLES = ['accountant', 'accountant_admin', 'super_admin']

/** Szybkie logowanie kontami testowymi. Widoczne tylko przy NEXT_PUBLIC_DEMO_MODE=true. */
export function DemoAccountsPanel({ onPick, disabled }: { onPick: (email: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)

  const withRoles = mockUsers.map(u => {
    const roles = mockCompanyUsers
      .filter(cu => cu.user_id === u.id)
      .flatMap(cu => {
        const c = cu as unknown as { role?: string; roles?: string[] }
        return c.roles ?? (c.role ? [c.role] : [])
      })
    return { user: u, isAccountant: roles.some(r => ACCOUNTANT_ROLES.includes(r)) }
  })

  const groups = [
    { label: 'Biuro rachunkowe', items: withRoles.filter(x => x.isAccountant) },
    { label: 'Klienci', items: withRoles.filter(x => !x.isAccountant) },
  ]

  return (
    <div className="rounded-lg border border-dashed bg-muted/40">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between rounded-lg px-4 py-3 text-sm font-medium transition-colors hover:bg-hover"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-amber-700 dark:text-amber-400" />
          Konta testowe (tryb demo)
        </span>
        <ChevronDown className={cn('h-4 w-4 transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="max-h-80 space-y-4 overflow-y-auto border-t px-4 py-3">
          {groups.map(g => (
            <div key={g.label} className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</p>
              {g.items.map(({ user }) => (
                <button
                  key={user.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(user.email)}
                  className="flex w-full flex-col items-start rounded-md border bg-card px-3 py-2 text-left text-sm transition hover:border-primary disabled:opacity-50"
                >
                  <span className="font-medium">{user.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {user.email} · {getUserCompanies(user.id).length} firm
                  </span>
                </button>
              ))}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Hasło do kont testowych: 12345678</p>
        </div>
      )}
    </div>
  )
}
