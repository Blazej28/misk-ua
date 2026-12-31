'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Copy, FileUp, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { plDateShort, type SiteProtocolItem } from '@/lib/invoicing/site-protocols'
import { api } from '@/lib/http/client'
import { invoiceItemsForProtocol } from '@/lib/invoicing/writer-invoices-core'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'
import {
  emptyProtocolForm,
  projectContractNumbers,
  protocolPayload,
  SiteProtocolForm,
  type ProtocolProject,
  type SiteProtocolFormValues,
} from '@/components/protocols/site-protocol-form'
import { ProjectRequestDialog } from '@/components/protocols/project-request-dialog'

interface Company {
  company_id: string
  company_name: string
  defaults: Record<string, string>
  contractor: { name: string; nip: string | null }
  contractor_rep?: { name: string | null; fixed: boolean; suggestions: string[] }
  projects: ProtocolProject[]
  /** Własna firma (Właściciel / uprawnienie „Protokoły”) */
  internal?: boolean
}

/** Wcześniejszy protokół jako szablon („Zacznij od”). */
interface Template {
  id: string
  number: string
  protocol_date: string
  project_id: string | null
  site: string | null
  contract_number: string | null
  client_name: string | null
  client_nip: string | null
  client_address: string | null
  client_representative: string | null
  contractor_representative: string | null
  items: SiteProtocolItem[]
  /** Szablon z wgranego pliku: ilości zostają (z dokumentu) */
  fromFile?: boolean
}

function NewProtocol() {
  const router = useRouter()
  const sp = useSearchParams()
  const firma = sp.get('firma')
  const projekt = sp.get('projekt')
  const faktura = sp.get('faktura')
  const [company, setCompany] = useState<Company | null>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [templates, setTemplates] = useState<Template[]>([])
  const [base, setBase] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  // „Protokół” przy fakturze: nazwy prac, jednostki i stawki z tej faktury
  const [fromInvoice, setFromInvoice] = useState<{
    id: string
    number: string | null
    items: ReturnType<typeof invoiceItemsForProtocol>
  } | null>(null)

  useEffect(() => {
    if (!faktura) return
    api<{ invoice: SalesInvoice; items: SalesInvoiceItem[] }>(
      `/api/protokolant/invoices/${encodeURIComponent(faktura)}`,
    )
      .then(r =>
        setFromInvoice({ id: faktura, number: r.invoice.number, items: invoiceItemsForProtocol(r.items ?? []) }),
      )
      .catch(e => {
        toast.error((e as Error).message)
        setFromInvoice({ id: faktura, number: null, items: [] })
      })
  }, [faktura])

  // „Wgraj plik jako szablon”: własny protokół (PDF / zdjęcie) – AI przepisuje strony, budowę, umowę,
  // przedstawicieli i prace; potem wszystko można zmienić w formularzu
  const fromFile = async (file: File) => {
    if (!company) return
    setReading(true)
    try {
      const fd = new FormData()
      fd.append('company_id', company.company_id)
      fd.append('file', file)
      const res = await fetch('/api/protokolant/templates', { method: 'POST', body: fd })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się odczytać pliku')
      const t = { ...(j.template as Template), fromFile: true }
      setTemplates(list => [t, ...list.filter(x => x.id !== t.id)])
      setBase(t.id)
      toast.success('Odczytano plik – sprawdź i popraw dane w formularzu')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
    }
  }

  useEffect(() => {
    api<{ companies: Company[] }>('/api/protokolant')
      .then(r => {
        const c = r.companies.find(x => x.company_id === firma) ?? r.companies[0]
        if (!c) router.replace('/protokolant')
        else setCompany(c)
      })
      .catch(e => toast.error((e as Error).message))
  }, [firma, router])

  useEffect(() => {
    if (!company) return
    api<{ templates: Template[] }>(`/api/protokolant/templates?company_id=${company.company_id}`)
      .then(r => setTemplates(r.templates))
      .catch(() => setTemplates([]))
  }, [company?.company_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (v: SiteProtocolFormValues, submit: boolean) => {
    if (!company) return
    setBusy(true)
    try {
      const r = await api<{ id: string; number: string; approved?: boolean }>('/api/protokolant/protocols', {
        method: 'POST',
        body: JSON.stringify({ ...protocolPayload(v), company_id: company.company_id, submit }),
      })
      toast.success(
        r.approved
          ? `Protokół ${r.number} zatwierdzony – możesz wystawić fakturę w firmie`
          : submit
            ? `Protokół ${r.number} wysłany do zatwierdzenia`
            : `Zapisano szkic ${r.number}`,
      )
      router.replace(`/protokolant/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  if (!company || (faktura && !fromInvoice)) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  // Projekt z linku „Protokół” przy projekcie: od razu podpowiadamy budowę, umowę i zleceniodawcę
  const chosen =
    company.projects.find(p => p.id === projekt) ?? (company.projects.length === 1 ? company.projects[0] : null)
  // Zleceniodawca z projektu ma pierwszeństwo przed domyślnym (protokolant może obsługiwać kilku niepowiązanych zleceniodawców)
  const otherClient = !!chosen?.buyer_name && chosen.buyer_name !== company.defaults.client_name
  const fromProject = chosen
    ? {
        project_id: chosen.id,
        site: chosen.name,
        ...(otherClient
          ? {
              client_name: chosen.buyer_name,
              client_nip: chosen.buyer_nip ?? '',
              client_address: '',
              client_representative: '',
              contract_number: '',
            }
          : {}),
        ...(chosen.buyer_nip ? { client_nip: chosen.buyer_nip } : {}),
        ...(projectContractNumbers(chosen)[0] ? { contract_number: projectContractNumbers(chosen)[0] } : {}),
      }
    : {}
  // „Zacznij od” wcześniejszego protokołu: te same strony, budowa, umowa i prace ze stawkami; ilości i daty od nowa
  const tpl = templates.find(t => t.id === base) ?? null
  const fromTemplate = tpl
    ? {
        ...(tpl.project_id && company.projects.some(p => p.id === tpl.project_id)
          ? { project_id: tpl.project_id }
          : { project_id: '' }),
        site: tpl.site ?? '',
        contract_number: tpl.contract_number ?? '',
        client_name: tpl.client_name ?? '',
        client_nip: tpl.client_nip ?? '',
        client_address: tpl.client_address ?? '',
        client_representative: tpl.client_representative ?? '',
        contractor_representative: tpl.contractor_representative ?? '',
        items: tpl.fromFile
          ? (tpl.items ?? [])
          : (tpl.items ?? []).map(i => ({ ...i, quantity: '' as unknown as number })),
      }
    : {}
  // Prace z wcześniejszych protokołów do wyboru (najnowsza stawka)
  const suggestions = [
    ...new Map(
      templates
        .flatMap(t => t.items ?? [])
        .reverse()
        .map(i => [i.name.trim().toLowerCase(), { name: i.name.trim(), unit: i.unit, unit_price: i.unit_price }]),
    ).values(),
  ]
    .filter(x => x.name)
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  // Przedstawiciele zleceniodawcy z zaproszenia i wcześniejszych protokołów – do wyboru, zawsze też do wpisania ręcznie
  const reps = [
    ...new Set(
      [company.defaults.client_representative, ...templates.map(t => t.client_representative)]
        .map(r => (r ?? '').trim())
        .filter(Boolean),
    ),
  ]
  const clientName = company.defaults.client_nip ? company.defaults.client_name || null : null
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
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          {templates.length > 0 && (
            <div className="min-w-[16rem] flex-1 space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Copy className="h-4 w-4 text-muted-foreground" /> Zacznij od
              </Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={base}
                onChange={e => setBase(e.target.value)}
              >
                <option value="">Nowy protokół (dane z zaproszenia i projektu)</option>
                {templates.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.fromFile ? `Z pliku: ${t.number}` : `Na podstawie ${t.number} z ${plDateShort(t.protocol_date)}`}
                    {t.site ? ` · ${t.site}` : ''}
                    {t.client_name ? ` · ${t.client_name}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Button variant="outline" disabled={reading} asChild>
            <label className="cursor-pointer">
              {reading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileUp className="mr-1.5 h-4 w-4" />}
              {reading ? 'Czytam plik…' : 'Wgraj swój protokół jako szablon'}
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={reading}
                onChange={e => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void fromFile(f)
                }}
              />
            </label>
          </Button>
          <p className="max-w-md text-xs text-muted-foreground">
            Szablon podstawi zleceniodawcę, budowę, umowę, przedstawicieli i prace ze stawkami. Wpisz tylko ilości i
            okres. Możesz też wgrać własny protokół (PDF albo zdjęcie) – dane z niego trafią do formularza do
            poprawienia.
          </p>
        </CardContent>
      </Card>
      {!tpl && !!fromInvoice?.items.length && (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          Na podstawie faktury {fromInvoice.number}: prace są już wpisane. Wpisz ilości i okres, sprawdź stawki (przy
          ryczałcie wpisz nową kwotę).
        </p>
      )}
      <SiteProtocolForm
        key={base || 'new'}
        busy={busy}
        onSave={save}
        projects={company.projects}
        onRequestProject={() => setAsking(true)}
        requestLabel={clientName || company.internal ? 'Dodaj projekt' : 'Poproś o inny projekt'}
        autoPick={added}
        itemSuggestions={suggestions}
        representativeSuggestions={reps}
        contractorRep={company.contractor_rep}
        initial={emptyProtocolForm({
          ...company.defaults,
          ...(tpl ? {} : fromProject),
          ...(!tpl && fromInvoice?.items.length ? { items: fromInvoice.items } : {}),
          ...fromTemplate,
          contractor_name: company.contractor.name,
          contractor_nip: company.contractor.nip ?? '',
        })}
      />
      <ProjectRequestDialog
        companyId={company.company_id}
        companyName={company.company_name}
        clientName={clientName}
        internal={!!company.internal}
        open={asking}
        onOpenChange={setAsking}
        onCreated={p => {
          setCompany(c =>
            c ? { ...c, projects: c.projects.some(x => x.id === p.id) ? c.projects : [...c.projects, p] } : c,
          )
          setAdded(p.id)
        }}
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
