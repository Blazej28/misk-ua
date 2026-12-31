'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, ClipboardList, FileText, FolderKanban, Loader2, Mail, Plus, Search, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { SiteProtocolStatusBadge } from '@/components/protocols/status-badge'
import { ProjectRequestDialog } from '@/components/protocols/project-request-dialog'
import { ClientInvoices } from '@/components/protocols/client-invoices'
import { invoiceScope } from '@/lib/invoicing/writer-invoices-core'
import { ProjectContracts, type ProtocolProject } from '@/components/protocols/site-protocol-form'
import { Badge } from '@/components/ui/badge'
import { matchesSearch } from '@/lib/search-text'
import { ownAppPath } from '@/lib/own-app-path'
import { useAuth } from '@/lib/auth'
import { fmtMoney, plDateShort, type SiteProtocolStatus } from '@/lib/invoicing/site-protocols'
import { InfoTip } from '@/components/personal/info-tip'
import { useUrlState } from '@/lib/use-url-state'

interface Company {
  company_id: string
  company_name: string
  /** Dane z zaproszenia (zleceniodawca protokolanta). */
  defaults?: Record<string, string>
  projects: ProtocolProject[]
  requests: { id: string; project_name: string; status: 'pending' | 'approved' | 'rejected'; created_at: string }[]
}
interface Invitation {
  id: string
  company_id: string
  company_name: string
  name: string
}
interface Row {
  id: string
  company_id: string
  company_name: string
  number: string
  status: SiteProtocolStatus
  protocol_date: string
  site: string | null
  client_name: string | null
  net_total: number
  reject_reason: string | null
  invoice: {
    number: string | null
    gross_total: number | null
    currency: string | null
    from_ksef?: boolean
    ksef_number?: string | null
    other_numbers?: string[]
    refs?: { id: string; number: string | null; correction: boolean }[]
  } | null
}

/** Panel protokolanta: lista własnych protokołów i faktur do nich. */
export default function ProtocolistHome() {
  const router = useRouter()
  const { currentUser } = useAuth()
  const [data, setData] = useState<{ companies: Company[]; protocols: Row[]; invitations?: Invitation[] } | null>(null)
  // Wyszukiwanie w adresie: „Wstecz” wraca z tym samym filtrem
  const [q, setQ] = useUrlState('q')
  const [asking, setAsking] = useState<Company | null>(null)

  const load = useCallback(() => {
    api<{ companies: Company[]; protocols: Row[]; invitations?: Invitation[] }>('/api/protokolant')
      .then(setData)
      .catch(e => {
        toast.error((e as Error).message)
        setData({ companies: [], protocols: [] })
      })
  }, [])
  useEffect(load, [load])
  const answer = async (inv: Invitation, action: 'accept' | 'decline') => {
    try {
      await api(`/api/protokolant/invitations/${inv.id}`, { method: 'POST', body: JSON.stringify({ action }) })
      toast.success(action === 'accept' ? `Jesteś protokolantem firmy ${inv.company_name}` : 'Zaproszenie odrzucone')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  // Zaproszenia z innych firm na mój adres e-mail: przyjmuję je tutaj, bez szukania linku
  const invitationsCard = (data?.invitations ?? []).length > 0 && (
    <Card className="border-primary/40">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="h-4 w-4 text-primary" /> Zaproszenia do sporządzania protokołów
        </CardTitle>
        <CardDescription>
          Firmy zaprosiły Cię na Twój adres e-mail. Po przyjęciu zobaczysz projekty, które Ci przypiszą.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {(data?.invitations ?? []).map(inv => (
          <div key={inv.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
            <div className="min-w-0 flex-1 font-medium">{inv.company_name}</div>
            <Button size="sm" onClick={() => answer(inv, 'accept')}>
              <Check className="mr-1 h-4 w-4" /> Przyjmij
            </Button>
            <Button size="sm" variant="ghost" onClick={() => answer(inv, 'decline')} title="Odrzuć">
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
  const newProtocol = (c: Company, projectId?: string) =>
    router.push(
      `/protokolant/nowy?firma=${encodeURIComponent(c.company_id)}${projectId ? `&projekt=${encodeURIComponent(projectId)}` : ''}`,
    )

  // Protokolant zna swojego zleceniodawcę – kolumnę z jego nazwą pokazujemy tylko, gdy protokoły są dla kilku zleceniodawców
  const norm = (v: string | null | undefined) =>
    (v ?? '')
      .replace(/["„”']/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  const manyClients = new Set((data?.protocols ?? []).map(r => norm(r.client_name)).filter(Boolean)).size > 1
  const shown = useMemo(
    () =>
      (data?.protocols ?? []).filter(r =>
        matchesSearch([r.number, r.site, r.client_name, r.company_name, r.invoice?.number], q),
      ),
    [data, q],
  )

  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />

  if (!data.companies.length && invitationsCard) return <div className="mx-auto max-w-lg">{invitationsCard}</div>
  if (!data.companies.length) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>Nie jesteś jeszcze protokolantem żadnej firmy</CardTitle>
          <CardDescription>
            Poproś firmę, dla której wykonujesz odbiory, o link z zaproszeniem i otwórz go po zalogowaniu.
          </CardDescription>
        </CardHeader>
        {/* Konto z własnym programem (firma, biuro, superadmin) trafiło tu przypadkiem: prosty powrót */}
        <CardContent className="flex flex-wrap gap-2">
          <Button onClick={() => router.push(ownAppPath(currentUser))}>
            {currentUser?.role === 'super_admin'
              ? 'Przejdź do panelu administratora'
              : currentUser?.has_companies
                ? 'Przejdź do panelu firmy'
                : 'Przejdź do swojego konta'}
          </Button>
          <Button
            variant="outline"
            onClick={() => (window.history.length > 1 ? router.back() : router.push(ownAppPath(currentUser)))}
          >
            Wstecz
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            Moje protokoły{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Sporządzasz protokół odbioru robót, firma go zatwierdza i wystawia fakturę. Fakturę zobaczysz tutaj przy
              protokole.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.companies.map(c => (
            <Button key={c.company_id} onClick={() => newProtocol(c)}>
              <Plus className="mr-1.5 h-4 w-4" /> Nowy protokół{data.companies.length > 1 ? ` · ${c.company_name}` : ''}
            </Button>
          ))}
        </div>
      </div>
      {invitationsCard}
      {data.companies.map(c => {
        const pending = (c.requests ?? []).filter(r => r.status === 'pending')
        const rejected = (c.requests ?? []).filter(r => r.status === 'rejected').slice(0, 3)
        return (
          <Card key={c.company_id}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FolderKanban className="h-4 w-4 text-primary" /> Twoje projekty
                  {data.companies.length > 1 ? ` · ${c.company_name}` : ''}
                </CardTitle>
                <CardDescription>
                  {c.defaults?.internal === '1'
                    ? 'Twoja firma: wszystkie projekty firmy. Brakuje budowy? Kliknij „Dodaj projekt”.'
                    : c.defaults?.client_nip
                      ? `Projekty zleceniodawcy ${c.defaults.client_name ?? ''}. Brakuje budowy? Kliknij „Dodaj projekt”.`
                      : c.projects.length
                        ? 'Do tych projektów możesz sporządzać protokoły. Potrzebujesz innego? Poproś firmę o dostęp.'
                        : 'Firma nie przypisała Ci jeszcze projektów. Możesz wpisać budowę ręcznie albo poprosić o dostęp do projektu.'}
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => setAsking(c)}>
                {c.defaults?.client_nip || c.defaults?.internal === '1' ? (
                  <Plus className="mr-1.5 h-4 w-4" />
                ) : (
                  <Send className="mr-1.5 h-4 w-4" />
                )}
                {c.defaults?.client_nip || c.defaults?.internal === '1' ? 'Dodaj projekt' : 'Poproś o inny projekt'}
              </Button>
            </CardHeader>
            {(c.projects.length > 0 || pending.length > 0 || rejected.length > 0) && (
              <CardContent className="space-y-2">
                {c.projects.length > 0 && (
                  <ul className="divide-y rounded-md border">
                    {c.projects.map(p => (
                      <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{p.name}</div>
                          <div className="truncate text-xs text-muted-foreground">{p.buyer_name}</div>
                          <div className="mt-1">
                            <ProjectContracts project={p} />
                          </div>
                        </div>
                        {p.status !== 'active' && <Badge variant="secondary">Zakończony</Badge>}
                        <Button size="sm" variant="ghost" onClick={() => newProtocol(c, p.id)}>
                          <Plus className="mr-1 h-4 w-4" /> Protokół
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {pending.map(r => (
                  <div key={r.id} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Badge variant="outline">Czeka na firmę</Badge> {r.project_name}
                  </div>
                ))}
                {rejected.map(r => (
                  <div key={r.id} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Badge variant="secondary">Odrzucona</Badge> {r.project_name}
                  </div>
                ))}
              </CardContent>
            )}
          </Card>
        )
      })}
      {asking && (
        <ProjectRequestDialog
          companyId={asking.company_id}
          companyName={asking.company_name}
          clientName={asking.defaults?.client_nip ? asking.defaults.client_name : null}
          internal={asking.defaults?.internal === '1'}
          open={!!asking}
          onOpenChange={v => !v && setAsking(null)}
          onSent={load}
          onCreated={load}
        />
      )}
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          className="pl-8"
          placeholder="Szukaj: numer, budowa, zleceniodawca, faktura"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>
      {shown.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
            <ClipboardList className="h-8 w-8" />
            Nie ma jeszcze protokołów. Kliknij „Nowy protokół”.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>{manyClients ? 'Budowa i zleceniodawca' : 'Budowa'}</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Faktura</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/protokolant/${r.id}`)}>
                    <TableCell className="whitespace-nowrap font-medium">{r.number}</TableCell>
                    <TableCell className="whitespace-nowrap">{plDateShort(r.protocol_date)}</TableCell>
                    {/* Jedna zawijana kolumna zamiast trzech – tabela mieści się bez poziomego przewijania */}
                    <TableCell className="min-w-[10rem] whitespace-normal">
                      <div className="line-clamp-1 font-medium">{r.site || '—'}</div>
                      {manyClients && <div className="line-clamp-1 text-xs text-muted-foreground">{r.client_name}</div>}
                      {data.companies.length > 1 && (
                        <div className="line-clamp-1 text-xs text-muted-foreground">dla: {r.company_name}</div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {fmtMoney(r.net_total)} грн
                    </TableCell>
                    <TableCell>
                      <SiteProtocolStatusBadge status={r.status} invoiced={!!r.invoice} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      {r.invoice ? (
                        <>
                          <Link
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                            href={`/protokolant/${r.id}/faktura`}
                          >
                            <FileText className="h-3.5 w-3.5" /> {r.invoice.number}
                          </Link>
                          {r.invoice.refs?.map(x => (
                            <Link
                              key={x.id}
                              className="block text-xs text-primary hover:underline"
                              href={`/protokolant/${r.id}/faktura?f=${x.id}`}
                            >
                              {x.correction ? `korekta ${x.number}` : x.number}
                            </Link>
                          ))}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      {data.companies
        .filter(c => !!invoiceScope(c.defaults))
        .map(c => (
          <ClientInvoices
            key={c.company_id}
            companyId={c.company_id}
            companyName={data.companies.length > 1 ? c.company_name : null}
            clientName={c.defaults?.client_name ?? null}
          />
        ))}
    </div>
  )
}
