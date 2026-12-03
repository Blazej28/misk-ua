'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, Loader2, RefreshCw, Send, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

interface Submission {
  id: string
  label: string | null
  env: 'prod' | 'test'
  method: 'auth' | 'signature'
  status: 'prepared' | 'sent' | 'done' | 'rejected' | 'error'
  reference_number: string | null
  status_code: number | null
  status_text: string | null
  error: string | null
  created_at: string
}

const STATUS: Record<Submission['status'], { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  prepared: { label: 'czeka na podpis', variant: 'outline' },
  sent: { label: 'wysłano, czeka na UPO', variant: 'secondary' },
  done: { label: 'UPO odebrane', variant: 'default' },
  rejected: { label: 'odrzucony', variant: 'destructive' },
  error: { label: 'błąd wysyłki', variant: 'destructive' },
}

/** Wysyłka pliku JPK do MF z programu: dane autoryzujące (osoba fizyczna) albo podpis kwalifikowany / zaufany. */
export function SendToMfDialog({ companyId, source, sourceId, title, owner }: { companyId: string; source: string; sourceId: string; title: string; owner?: { nip?: string; firstName?: string; lastName?: string; birthDate?: string } }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Submission[]>([])
  const [ready, setReady] = useState(true)
  const [method, setMethod] = useState<'auth' | 'signature'>('auth')
  const [test, setTest] = useState(false)
  const [auth, setAuth] = useState({ nip: owner?.nip ?? '', firstName: owner?.firstName ?? '', lastName: owner?.lastName ?? '', birthDate: owner?.birthDate ?? '', amount: '' })
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/mf/wysylka?company_id=${companyId}&source=${source}&source_id=${sourceId}`, { cache: 'no-store' })
    const j = await res.json()
    setReady(j.ready !== false)
    setList(j.submissions ?? [])
  }, [companyId, source, sourceId])
  useEffect(() => {
    if (open) load()
  }, [open, load])

  const post = async (payload: Record<string, unknown>, key: string) => {
    setBusy(key)
    try {
      const res = await fetch('/api/mf/wysylka', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company_id: companyId, ...payload }) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Nie udało się')
      return j
    } catch (e) {
      toast.error((e as Error).message, { duration: 12000 })
      return null
    } finally {
      setBusy(null)
      load()
    }
  }

  const send = async () => {
    const j = await post({ action: 'send', source, source_id: sourceId, env: test ? 'test' : 'prod', method, auth: method === 'auth' ? auth : undefined }, 'send')
    if (!j) return
    if (j.status === 'prepared') toast.success('Pobierz plik metadanych, podpisz go i wgraj podpisany plik poniżej')
    else toast.success(`Wysłano do MF. Numer referencyjny: ${j.reference}`)
  }

  const uploadSigned = async (id: string, file: File) => {
    const signed = await file.text()
    const j = await post({ action: 'signed', id, signed }, 'signed' + id)
    if (j) toast.success(`Wysłano do MF. Numer referencyjny: ${j.reference}`)
  }

  const status = async (id: string) => {
    const j = await post({ action: 'status', id }, 'status' + id)
    if (j) toast[j.status === 'rejected' ? 'error' : 'success'](`${j.code}: ${j.description}`)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" title="Wyślij do MF"><Send className="h-4 w-4" /></Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Wyślij do Ministerstwa Finansów: {title}</DialogTitle>
          <DialogDescription>Plik jest pakowany, szyfrowany i wysyłany do bramki e-dokumenty.mf.gov.pl. Po kilku minutach sprawdź status i pobierz UPO.</DialogDescription>
        </DialogHeader>
        {!ready && <p className="text-sm text-amber-700">Najpierw uruchom skrypt SQL 154-wysylka-mf.sql w Supabase.</p>}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={method === 'auth' ? 'default' : 'outline'} onClick={() => setMethod('auth')}>Dane autoryzujące (osoba fizyczna)</Button>
            <Button size="sm" variant={method === 'signature' ? 'default' : 'outline'} onClick={() => setMethod('signature')}>Podpis kwalifikowany / zaufany</Button>
          </div>
          {method === 'auth' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div><Label className="text-xs">NIP podatnika</Label><Input value={auth.nip} onChange={e => setAuth({ ...auth, nip: e.target.value })} /></div>
              <div><Label className="text-xs">Data urodzenia</Label><Input type="date" value={auth.birthDate} onChange={e => setAuth({ ...auth, birthDate: e.target.value })} /></div>
              <div><Label className="text-xs">Pierwsze imię</Label><Input value={auth.firstName} onChange={e => setAuth({ ...auth, firstName: e.target.value })} /></div>
              <div><Label className="text-xs">Nazwisko</Label><Input value={auth.lastName} onChange={e => setAuth({ ...auth, lastName: e.target.value })} /></div>
              <div className="sm:col-span-2"><Label className="text-xs">Kwota przychodu z zeznania rocznego sprzed dwóch lat (0, jeśli nie było)</Label><Input inputMode="decimal" value={auth.amount} onChange={e => setAuth({ ...auth, amount: e.target.value })} /></div>
              <p className="text-xs text-muted-foreground sm:col-span-2">Dla jednoosobowej działalności. Dane autoryzujące nie są zapisywane w programie. Spółki podpisują podpisem kwalifikowanym.</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Kliknij „Przygotuj”, pobierz plik metadanych, podpisz go podpisem kwalifikowanym albo zaufanym (format XAdES, otoczony albo otaczający, np. w aplikacji do podpisu albo na podpis.gov.pl) i wgraj podpisany plik przy tej wysyłce.</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><Switch checked={test} onCheckedChange={setTest} /> środowisko testowe MF (bez skutków prawnych)</label>
            <Button onClick={send} disabled={!!busy || !ready}>{busy === 'send' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} {method === 'auth' ? (test ? 'Wyślij testowo' : 'Wyślij do MF') : 'Przygotuj do podpisu'}</Button>
          </div>
        </div>

        {list.length > 0 && (
          <div className="mt-2 space-y-2">
            <p className="text-sm font-medium">Wysyłki tego pliku</p>
            {list.map(s => (
              <div key={s.id} className="rounded-md border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={STATUS[s.status].variant}>{STATUS[s.status].label}</Badge>
                  {s.env === 'test' && <Badge variant="outline">test</Badge>}
                  <span className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString('pl-PL')}</span>
                  {s.reference_number && <span className="font-mono text-xs">{s.reference_number}</span>}
                </div>
                {(s.status_text || s.error) && <p className="mt-1 text-xs text-muted-foreground">{s.status_code ? `${s.status_code}: ` : ''}{s.error || s.status_text}</p>}
                <div className="mt-1 flex flex-wrap gap-2">
                  {s.status === 'prepared' && (
                    <>
                      <Button size="sm" variant="outline" asChild><a href={`/api/mf/wysylka?company_id=${companyId}&id=${s.id}&download=init`}><Download className="mr-1 h-3 w-3" /> Plik do podpisu</a></Button>
                      <Button size="sm" variant="outline" asChild disabled={busy === 'signed' + s.id}>
                        <label className="cursor-pointer"><Upload className="mr-1 h-3 w-3" /> Wgraj podpisany i wyślij<input type="file" accept=".xml,.xades" className="hidden" onChange={e => e.target.files?.[0] && uploadSigned(s.id, e.target.files[0])} /></label>
                      </Button>
                    </>
                  )}
                  {(s.status === 'sent' || s.status === 'rejected' || s.status === 'done') && s.reference_number && (
                    <Button size="sm" variant="outline" onClick={() => status(s.id)} disabled={busy === 'status' + s.id}><RefreshCw className="mr-1 h-3 w-3" /> Sprawdź status</Button>
                  )}
                  {s.status === 'done' && <Button size="sm" asChild><a href={`/api/mf/wysylka?company_id=${companyId}&id=${s.id}&download=upo`}><Download className="mr-1 h-3 w-3" /> Pobierz UPO</a></Button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
