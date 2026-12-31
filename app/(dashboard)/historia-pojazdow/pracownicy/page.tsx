'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Trash2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { MigrationNotice, Page, VhHeader } from '@/components/historia-pojazdow/ui'

interface Worker {
  id: string
  name: string
  phone: string
  active: boolean
}

/**
 * Pracownicy, którzy wysyłają zdjęcia aut na WhatsAppie do MiSKi. Nie potrzebują konta w programie
 * i nie widzą historii pojazdów – tylko wysyłają.
 */
export default function VehicleHistoryWorkers() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [workers, setWorkers] = useState<Worker[] | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await api<{ workers: Worker[] }>(
        `/api/historia-pojazdow/workers?company_id=${encodeURIComponent(companyId)}`,
      )
      setWorkers(r.workers)
    } catch (e) {
      const d = (e as Error & { data?: { needsMigration?: boolean } }).data
      if (d?.needsMigration) setNeedsMigration(true)
      else toast.error((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    void load()
  }, [load])

  async function add() {
    if (!companyId) return
    setBusy(true)
    try {
      await api('/api/historia-pojazdow/workers', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, name, phone }),
      })
      setName('')
      setPhone('')
      toast.success('Pracownik dodany.')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    try {
      await api(`/api/historia-pojazdow/workers/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function remove(w: Worker) {
    if (!window.confirm(`Usunąć ${w.name} z listy? Jego wpisy w historii aut zostaną.`)) return
    try {
      await api(`/api/historia-pojazdow/workers/${w.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  return (
    <Page>
      <VhHeader title="Historia pojazdów" />
      <MigrationNotice show={needsMigration} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Jak pracownicy wysyłają zdjęcia</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p>
            Dodaj numer telefonu pracownika poniżej. Pracownik nie potrzebuje konta w programie i nie widzi historii aut
            – tylko wysyła na WhatsAppie do MiSKi:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              zdjęcie auta z podpisem: numer rejestracyjny, usługa i „przed” albo „po”, np. <b>„WX12345 mycie przed”</b>
              ,
            </li>
            <li>
              kolejne zdjęcia bez podpisu (do 3 godzin) trafiają do tego samego auta; „po” przełącza na zdjęcia po
              usłudze,
            </li>
            <li>„uszkodzenia” = stan auta przy przyjęciu, „faktura” albo „rachunek” = dokument do wpisu,</li>
            <li>
              sam tekst, np. <b>„WX12345 konserwacja podwozia, przebieg 123 000 km”</b>, zapisuje usługę bez zdjęć,
            </li>
            <li>„pomoc” – instrukcja.</li>
          </ul>
          <p className="text-muted-foreground">
            Zdjęcia bez numeru rejestracyjnego czekają na liście pojazdów w ramce „Zdjęcia z WhatsAppa bez numeru
            rejestracyjnego”.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Pracownicy</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="vhw-name">Imię i nazwisko</Label>
              <Input id="vhw-name" value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vhw-phone">Telefon (WhatsApp)</Label>
              <Input id="vhw-phone" value={phone} onChange={e => setPhone(e.target.value)} placeholder="600 123 456" />
            </div>
            <Button onClick={add} disabled={busy || !name.trim() || !phone.trim()}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <UserPlus className="mr-1 h-4 w-4" />} Dodaj
              pracownika
            </Button>
          </div>
          {!workers ? (
            !needsMigration && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : workers.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nikt jeszcze nie wysyła zdjęć. Dodaj pierwszego pracownika.</p>
          ) : (
            <div className="divide-y">
              {workers.map(w => (
                <div key={w.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span className="min-w-40 font-medium">{w.name}</span>
                  <span className="font-mono">{w.phone}</span>
                  <label className="ml-auto flex items-center gap-2">
                    <Switch
                      checked={w.active}
                      onCheckedChange={on => patch(w.id, { active: on })}
                      aria-label="Może wysyłać"
                    />
                    {w.active ? 'Może wysyłać' : 'Wstrzymany'}
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => remove(w)}>
                    <Trash2 className="h-4 w-4" />
                    <span className="sr-only">Usuń pracownika</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </Page>
  )
}
