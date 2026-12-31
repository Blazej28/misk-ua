'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Plus, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { BankConnections } from '@/components/bank/bank-connections'
import { checkAccount, KIND_LABEL, prettyAccount, type AccountKind } from '@/lib/bank/accounts'
import {
  byKind,
  KINDS,
  SOURCE_LABEL,
  selectCls,
  useBankOverview,
  type Account,
} from '@/components/bank/accounts-shared'

export default function BankIntegrationPage() {
  return (
    <Suspense>
      <BankIntegration />
    </Suspense>
  )
}

/**
 * Ustawienia → Integracje → „Bank – rachunki i połączenia”: połączenie z bankiem (kraj, bank, „Połącz z bankiem”, „Odnów zgodę”, „Odłącz”),
 * ręczne dodanie rachunku i usunięte rachunki. Na Rachunkach firmy zostaje sam podgląd i „Odśwież teraz”.
 */
function BankIntegration() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const { data, error, load } = useBankOverview(cid)
  const [busy, setBusy] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ account_number: '', name: '', kind: 'additional' as AccountKind })

  const active = (data?.accounts ?? []).filter(a => a.status === 'active').sort(byKind)
  const rejected = (data?.accounts ?? []).filter(a => a.status === 'rejected')

  const restore = async (a: Account) => {
    setBusy(a.id)
    try {
      await api(`/api/invoicing/bank-accounts/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) })
      toast.success('Przywrócono rachunek wraz z przelewami własnymi')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const formCheck = form.account_number.trim() ? checkAccount(form.account_number) : null
  const add = async () => {
    if (!cid || !formCheck?.valid) return
    setAdding(true)
    try {
      const r = await api<{ existed?: boolean }>('/api/invoicing/bank-accounts', {
        method: 'POST',
        body: JSON.stringify({
          company_id: cid,
          account_number: formCheck.number,
          name: form.name,
          kind: form.kind,
          bank_name: formCheck.bank,
        }),
      })
      toast.success(r.existed ? 'Ten rachunek już był na liście — zaktualizowano go' : 'Dodano rachunek')
      setForm({ account_number: '', name: '', kind: 'additional' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setAdding(false)
    }
  }

  if (!activeCompany || !cid) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link
          href="/integrations"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Integracje
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Bank – rachunki i połączenia</h1>
        <p className="text-sm text-muted-foreground">
          Tu łączysz firmę z bankiem i dodajesz rachunki. Salda, historię i „Odśwież teraz” widać w{' '}
          <Link href="/invoices/bank/accounts" className="underline">
            Rachunkach firmy
          </Link>
          .
        </p>
      </div>

      <BankConnections companyId={cid} onChanged={load} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Rachunki firmy ({active.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {!data && !error && <Loader2 className="h-4 w-4 animate-spin" />}
          {data && active.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nie ma jeszcze rachunków. Połącz bank, wgraj wyciąg albo dodaj rachunek poniżej.
            </p>
          )}
          {active.map(a => (
            <Link
              key={a.id}
              href={`/invoices/bank/accounts/${a.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm hover:bg-muted/40"
            >
              <div className="min-w-0">
                <div className="font-medium">{a.name || KIND_LABEL[a.kind]}</div>
                <div className="font-mono text-xs tabular-nums text-muted-foreground break-all">
                  {prettyAccount(a.account_number)} · {a.bank_name || a.check.bank || 'bank nierozpoznany'}
                </div>
              </div>
              <div className="flex gap-1.5">
                <Badge variant={a.kind === 'main' ? 'default' : 'secondary'}>{KIND_LABEL[a.kind]}</Badge>
                <Badge variant="outline">{SOURCE_LABEL[a.source]}</Badge>
              </div>
            </Link>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dodaj rachunek ręcznie</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[2fr_1.5fr_1fr_auto] md:items-end">
          <div className="space-y-1">
            <Label htmlFor="acc-number">Numer rachunku (NRB lub IBAN)</Label>
            <Input
              id="acc-number"
              value={form.account_number}
              onChange={e => setForm(f => ({ ...f, account_number: e.target.value }))}
              placeholder="12 3456 7890 …"
            />
            {formCheck && (
              <p
                className={`text-xs ${formCheck.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}
              >
                {formCheck.valid ? `Numer poprawny${formCheck.bank ? ` · ${formCheck.bank}` : ''}` : formCheck.problem}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="acc-name">Nazwa robocza</Label>
            <Input
              id="acc-name"
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="np. Rachunek VAT PKO"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="acc-kind">Rodzaj</Label>
            <select
              id="acc-kind"
              className={`${selectCls} w-full`}
              value={form.kind}
              onChange={e => setForm(f => ({ ...f, kind: e.target.value as AccountKind }))}
            >
              {KINDS.map(k => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </div>
          <Button onClick={add} disabled={adding || !formCheck?.valid}>
            {adding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Dodaj
          </Button>
        </CardContent>
      </Card>

      {rejected.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Usunięte rachunki ({rejected.length})</CardTitle>
            <p className="text-sm text-muted-foreground">
              Oznaczone jako „to nie jest rachunek firmy”. Przywrócenie oznacza znowu przelewy na ten rachunek jako
              własne.
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            {rejected.map(a => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
              >
                <div className="min-w-0">
                  {a.name && <div className="font-medium">{a.name}</div>}
                  <div className="font-mono tabular-nums break-all">{prettyAccount(a.account_number)}</div>
                </div>
                <Button size="sm" variant="outline" onClick={() => restore(a)} disabled={busy === a.id}>
                  <Undo2 className="mr-1 h-4 w-4" /> Przywróć
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
