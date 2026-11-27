'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/components/invoicing/api'
import { emptyProtocolForm, projectContractNumbers, protocolPayload, SiteProtocolForm, type ProtocolProject, type SiteProtocolFormValues } from '@/components/protocols/site-protocol-form'
import { ProjectRequestDialog } from '@/components/protocols/project-request-dialog'

interface Company {
  company_id: string
  company_name: string
  defaults: Record<string, string>
  contractor: { name: string; nip: string | null }
  projects: ProtocolProject[]
}

function NewProtocol() {
  const router = useRouter()
  const sp = useSearchParams()
  const firma = sp.get('firma')
  const projekt = sp.get('projekt')
  const [company, setCompany] = useState<Company | null>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)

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
  // Projekt z linku „Protokół” przy projekcie: od razu podpowiadamy budowę, umowę i zleceniodawcę
  const chosen = company.projects.find(p => p.id === projekt) ?? (company.projects.length === 1 ? company.projects[0] : null)
  // Zleceniodawca z projektu ma pierwszeństwo przed domyślnym (protokolant może obsługiwać kilku niepowiązanych zleceniodawców)
  const otherClient = !!chosen?.buyer_name && chosen.buyer_name !== company.defaults.client_name
  const fromProject = chosen
    ? {
        project_id: chosen.id,
        site: chosen.name,
        ...(otherClient ? { client_name: chosen.buyer_name, client_nip: chosen.buyer_nip ?? '', client_address: '', client_representative: '', contract_number: '' } : {}),
        ...(chosen.buyer_nip ? { client_nip: chosen.buyer_nip } : {}),
        ...(projectContractNumbers(chosen)[0] ? { contract_number: projectContractNumbers(chosen)[0] } : {}),
      }
    : {}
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
        projects={company.projects}
        onRequestProject={() => setAsking(true)}
        initial={emptyProtocolForm({ ...company.defaults, ...fromProject, contractor_name: company.contractor.name, contractor_nip: company.contractor.nip ?? '' })}
      />
      <ProjectRequestDialog companyId={company.company_id} companyName={company.company_name} open={asking} onOpenChange={setAsking} />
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
