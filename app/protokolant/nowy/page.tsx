'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/components/invoicing/api'
import { emptyProtocolForm, protocolPayload, SiteProtocolForm, type SiteProtocolFormValues } from '@/components/protocols/site-protocol-form'

interface Company {
  company_id: string
  company_name: string
  defaults: Record<string, string>
  contractor: { name: string; nip: string | null }
}

function NewProtocol() {
  const router = useRouter()
  const firma = useSearchParams().get('firma')
  const [company, setCompany] = useState<Company | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ companies: Company[] }>('/api/protokolant')
      .then(r => {
        const c = r.companies.find(x => x.company_id === firma) ?? r.companies[0]
        if (!c) router.replace('/protokolant')
        else setCompany(c)
      })
      .catch(e => toast.error((e as Error).message))
  }, [firma, router])

  const save = async (v: SiteProtocolFormValues, submit: boolean) => {
    if (!company) return
    setBusy(true)
    try {
      const r = await api<{ id: string; number: string }>('/api/protokolant/protocols', {
        method: 'POST',
        body: JSON.stringify({ ...protocolPayload(v), company_id: company.company_id, submit }),
      })
      toast.success(submit ? `Protokół ${r.number} wysłany do zatwierdzenia` : `Zapisano szkic ${r.number}`)
      router.replace(`/protokolant/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  if (!company) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/protokolant">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Moje protokoły
          </Link>
        </Button>
        <h1 className="text-xl font-semibold">Nowy protokół odbioru robót · {company.company_name}</h1>
      </div>
      <SiteProtocolForm
        busy={busy}
        onSave={save}
        initial={emptyProtocolForm({ ...company.defaults, contractor_name: company.contractor.name, contractor_nip: company.contractor.nip ?? '' })}
      />
    </div>
  )
}

export default function NewProtocolPage() {
  return (
    <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}>
      <NewProtocol />
    </Suspense>
  )
}
