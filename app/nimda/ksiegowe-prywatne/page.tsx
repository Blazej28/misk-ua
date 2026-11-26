'use client'

import Link from 'next/link'
import { ArrowLeft, Loader2, UserCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AdvisorsAdmin, useAccountantData } from '@/components/personal/accountant-access'

/** Superadmin: nasze księgowe widoczne na liście w koncie prywatnym (imię, miasto, online, opis). */
export default function PrivateAdvisorsAdminPage() {
  const { data, load, error } = useAccountantData()
  return (
    <div className="space-y-6 p-6">
      <Button variant="ghost" className="-ml-2 w-fit" asChild>
        <Link href="/nimda"><ArrowLeft className="mr-2 h-4 w-4" /> Wróć do panelu admina</Link>
      </Button>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight"><UserCheck className="h-6 w-6 text-primary" /> Księgowe dla osób prywatnych</h1>
        <p className="text-muted-foreground">Osoby z kontem prywatnym wybierają z tej listy księgową i dają jej dostęp do swojego PIT. Widzą imię, miasto, opis i oznaczenie online.</p>
      </div>
      {!data && error && <p className="text-sm text-red-400">{error}</p>}
      {!data && !error && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
      {data && !data.ready && <p className="text-sm text-muted-foreground">Lista nie jest jeszcze włączona: w bazie brakuje tabel. Wklej w Supabase SQL z pliku 065-dostep-ksiegowej.sql.</p>}
      {data?.ready && data.admin && <AdvisorsAdmin list={data.admin} onSaved={load} />}
      {data?.ready && !data.admin && <p className="text-sm text-muted-foreground">Tylko dla superadmina.</p>}
    </div>
  )
}
