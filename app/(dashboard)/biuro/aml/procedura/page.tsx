'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { procedureText } from '@/lib/aml/texts'
import { fmtDay } from '@/components/office/aml/aml-ui'

/** Wzór wewnętrznej procedury AML biura do wydruku (Panel biura → AML → Procedura i szkolenia). */
function Procedure() {
  const sp = useSearchParams()
  const adopted = sp?.get('data') || null
  const doc = procedureText({ office: sp?.get('biuro') || '…', responsible: sp?.get('osoba') || null, adopted: adopted ? fmtDay(adopted) : null })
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
