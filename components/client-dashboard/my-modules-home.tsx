'use client'

import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { useNavModel } from '@/components/nav/use-nav-model'
import { Card, CardContent } from '@/components/ui/card'

/**
 * Panel klienta dla osoby bez dostępu do księgowości (np. Brygadzista, Magazynier, Mechanik z własnej roli):
 * zamiast „Nie masz dostępu” – kafelki z tym, co ta osoba ma w menu (te same filtry uprawnień co menu boczne).
 */
export function MyModulesHome() {
  const { clientNavGroups } = useNavModel()
  const groups = clientNavGroups
    .map(g => ({ ...g, items: g.items.filter(i => i.href !== '/client') }))
    .filter(g => g.items.length > 0)

  if (!groups.length) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Nie masz jeszcze dostępu do żadnego modułu tej firmy. Poproś administratora firmy o uprawnienia.
        </CardContent>
      </Card>
    )
  }

  return (
    <section aria-labelledby="my-modules-title" className="space-y-4">
      <h2 id="my-modules-title" className="text-base font-semibold">
        Twoja praca w tej firmie
      </h2>
      {groups.map(g => (
        <div key={g.id}>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</p>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map(i => {
              const Icon = i.icon
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    className="group flex items-center gap-3 rounded-xl border bg-card p-3 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="flex-1">{i.title}</span>
                    <ChevronRight
                      className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}
