'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Loader2, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ProcedureDoc } from '@/lib/aml/procedure-core'
import { amlApi } from '@/components/office/aml/aml-ui'

/**
 * Procedura AML biura do wydruku (Panel biura → AML → Procedura i szkolenia): ?office=<firma biura>,
 * ?wersja=<id> – przyjęta wersja w brzmieniu z dnia przyjęcia; bez niej – wersja według obecnej ustawy.
 */
function Procedure() {
  const sp = useSearchParams()
  const office = sp?.get('office') ?? ''
  const id = sp?.get('wersja') ?? ''
  const [doc, setDoc] = useState<ProcedureDoc | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    amlApi<{ doc: ProcedureDoc }>(
      `/api/office/aml/procedure?${new URLSearchParams({ ...(office ? { office } : {}), ...(id ? { id } : {}) })}`,
    )
      .then(d => setDoc(d.doc))
      .catch(e => setError((e as Error).message))
  }, [office, id])
  if (error) return <p className="p-6 text-red-700">{error}</p>
  if (!doc) return <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-muted-foreground" />
  return (
    <div className="mx-auto max-w-3xl space-y-4 bg-white p-6 text-black print:p-0">
      <div className="flex justify-end print:hidden">
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="mr-1 h-4 w-4" /> {doc.print}
        </Button>
      </div>
      <h1 className="text-xl font-bold">{doc.title}</h1>
      {doc.sections.map(s => (
        <section key={s.h} className="space-y-1">
          <h2 className="font-semibold">{s.h}</h2>
          {s.p.map((p, i) => (
            <p key={i} className="text-sm leading-relaxed">
              {p}
            </p>
          ))}
        </section>
      ))}
      <div className="grid grid-cols-2 gap-8 pt-12 text-sm">
        <div className="border-t pt-1">{doc.signPlace}</div>
        <div className="border-t pt-1">{doc.signWho}</div>
      </div>
    </div>
  )
}

export default function AmlProcedurePage() {
  return (
    <Suspense fallback={null}>
      <Procedure />
    </Suspense>
  )
}
