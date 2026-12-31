'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Wand2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { missingFeature } from '@/lib/demo/personalize'
import { useDemoWishlist } from '@/components/demo/demo-wishlist-nav'
import { PersonalizeDemoDialog } from '@/components/demo/personalize-dialog'

/** Funkcja z listy „napiszemy dla Ciebie”: czego jeszcze nie ma w programie, a co przygotujemy na prośbę klienta demo. */
function ForYou() {
  const params = useSearchParams()
  const { activeCompany, currentUser } = useApp()
  const [open, setOpen] = useState(false)
  const all = useDemoWishlist(activeCompany?.is_demo ? activeCompany.id : null)
  const f = missingFeature(params.get('f') ?? '')

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/client"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Panel klienta
      </Link>
      {f ? (
        <Card className="overflow-hidden border-primary/30">
          <div className="bg-primary px-6 py-8 text-primary-foreground">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
              <Wand2 className="h-3.5 w-3.5" /> Napiszemy dla Ciebie
            </span>
            <h1 className="mt-4 text-2xl font-semibold !text-primary-foreground sm:text-3xl">{f.label}</h1>
          </div>
          <CardContent className="space-y-5 p-6">
            <p className="text-base leading-relaxed">{f.desc}</p>
            <div className="rounded-xl border border-dashed border-primary/40 bg-primary/5 p-4 text-sm">
              <p className="font-medium">Tej funkcji jeszcze nie ma w programie, ale zapisaliśmy Twoją prośbę.</p>
              <p className="mt-1 text-muted-foreground">
                Przygotujemy ją pod Twoją firmę. Odezwiemy się, żeby dopytać o szczegóły i pokazać, jak będzie działać.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setOpen(true)}>
                <Wand2 className="mr-2 h-4 w-4" /> Dopisz kolejne potrzeby
              </Button>
              <Button variant="outline" asChild>
                <Link href="/register">Załóż prawdziwe konto</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Nie znaleźliśmy tej funkcji. Wybierz ją z menu po lewej.
          </CardContent>
        </Card>
      )}
      {all.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Wszystko, co napiszemy dla Ciebie</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {all.map(x => (
              <li key={x.id}>
                <Link
                  href={`/dla-ciebie?f=${x.id}`}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition hover:border-primary ${x.id === f?.id ? 'border-primary bg-primary/5' : ''}`}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" /> {x.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {activeCompany?.is_demo && (
        <PersonalizeDemoDialog
          open={open}
          onOpenChange={setOpen}
          companyId={activeCompany.id}
          userId={currentUser?.id}
        />
      )}
    </div>
  )
}

export default function ForYouPage() {
  return (
    <Suspense fallback={null}>
      <ForYou />
    </Suspense>
  )
}
