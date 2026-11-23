'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { FileText, Loader2, Plus, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import type { EmploymentContract, Employee } from '@/lib/types'
import type { Worker } from '@/lib/hr/attendance/types'
import { api } from '@/components/invoicing/api'
import { ContractEnd } from '@/components/hr/contract-end'
import { openWorkerFile, uploadWorkerFile } from '@/components/hr/worker-documents'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { contractLabel } from '@/lib/hr/contract-types'

interface ContractFile {
  id: string
  worker_id: string
  name: string
  created_at: string
}

const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '-')

export default function ContractsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [employment, setEmployment] = useState<(EmploymentContract & { employee?: Employee })[]>([])
  const [workers, setWorkers] = useState<Worker[]>([])
  const [files, setFiles] = useState<ContractFile[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<{ workerId: string } | null>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    const q = encodeURIComponent(companyId)
    const [emp, ws, fs] = await Promise.allSettled([
      fetch(`/api/hr/contracts?companyId=${q}`).then(r => (r.ok ? r.json() : [])),
      api<{ workers: Worker[] }>(`/api/hr/attendance/workers?companyId=${q}`),
      api<{ files: ContractFile[] }>(`/api/hr/attendance/documents?companyId=${q}&kind=contract`),
    ])
    if (emp.status === 'fulfilled' && Array.isArray(emp.value)) setEmployment(emp.value)
    if (ws.status === 'fulfilled') setWorkers(ws.value.workers)
    else toast.error((ws.reason as Error).message)
    if (fs.status === 'fulfilled') setFiles(fs.value.files)
    setLoading(false)
  }, [companyId])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const filesBy = useMemo(() => {
    const m = new Map<string, ContractFile[]>()
    for (const f of files) m.set(f.worker_id, [...(m.get(f.worker_id) ?? []), f])
    return m
  }, [files])

  // Umowy zlecenia z kartoteki: każda osoba z numerem albo datą umowy (aktywni na górze)
  const mandates = useMemo(
    () =>
      workers
        .filter(w => w.contract_number || w.contract_start || w.contract_date || w.contract_end || filesBy.has(w.id))
        .sort((a, b) => Number(b.active) - Number(a.active) || a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl')),
    [workers, filesBy],
  )

  const open = async (id: string) => {
    try {
      await openWorkerFile(id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Umowy</h1>
          <p className="text-muted-foreground">Umowy zlecenia z kartoteki i umowy o pracę, z plikami umów</p>
        </div>
        <Button onClick={() => setEditing({ workerId: '' })} disabled={!companyId}>
          <Plus className="mr-2 h-4 w-4" />
          Nowa umowa
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Umowy zlecenia ({mandates.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !mandates.length ? (
            <p className="text-muted-foreground">
              Brak umów zlecenia. Kliknij „Nowa umowa” albo uzupełnij numer i daty umowy w{' '}
              <Link className="underline" href="/hr/attendance?tab=workers">
                kartotece
              </Link>
              .
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Osoba</TableHead>
                    <TableHead>Nr umowy</TableHead>
                    <TableHead>Rodzaj</TableHead>
                    <TableHead>Zawarta</TableHead>
                    <TableHead>Od</TableHead>
                    <TableHead>Do</TableHead>
                    <TableHead>Plik umowy</TableHead>
                    <TableHead className="text-right">Akcje</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mandates.map(w => {
                    const fs = filesBy.get(w.id) ?? []
                    return (
                      <TableRow key={w.id} className={w.active ? '' : 'opacity-60'}>
                        <TableCell className="font-medium">
                          {w.last_name} {w.first_name}
                          {!w.active && (
                            <Badge variant="outline" className="ml-2">
                              nieaktywna
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{w.contract_number || '-'}</TableCell>
                        <TableCell>Umowa zlecenia</TableCell>
                        <TableCell className="whitespace-nowrap">{d(w.contract_date)}</TableCell>
                        <TableCell className="whitespace-nowrap">{d(w.contract_start)}</TableCell>
                        <TableCell>
                          <ContractEnd end={w.contract_end} />
                        </TableCell>
                        <TableCell>
                          {fs.length ? (
                            <div className="flex flex-col gap-1">
                              {fs.map(f => (
                                <button key={f.id} className="flex max-w-56 items-center gap-1.5 text-left text-sm hover:underline" onClick={() => open(f.id)}>
                                  <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                                  <span className="truncate">{f.name}</span>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">brak pliku</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" onClick={() => setEditing({ workerId: w.id })}>
                              <Upload className="mr-1 h-4 w-4" /> {fs.length ? 'Zmień' : 'Wgraj'}
                            </Button>
                            <Link href={`/hr/attendance?tab=workers&edit=${w.id}`}>
                              <Button variant="ghost" size="sm">
                                Kartoteka
                              </Button>
                            </Link>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {employment.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Umowy o pracę ({employment.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {employment.map(c => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <div>
                  <p className="font-medium">
                    {c.employee?.first_name} {c.employee?.last_name}
                  </p>
                  <p className="text-muted-foreground">
                    {contractLabel(c.contract_type)} · od {d(c.start_date)} do{' '}
                    {c.is_permanent || !c.end_date ? 'czasu nieokreślonego' : d(c.end_date)}
                  </p>
                </div>
                <Badge variant={c.is_active ? 'default' : 'outline'}>{c.is_active ? 'Aktywna' : 'Nieaktywna'}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {editing && (
        <ContractDialog
          workers={workers}
          workerId={editing.workerId}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </div>
  )
}

/** Nowa umowa zlecenia: wybór osoby z kartoteki, numer, daty i plik umowy (PDF albo skan). */
function ContractDialog({
  workers,
  workerId,
  onClose,
  onSaved,
}: {
  workers: Worker[]
  workerId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [id, setId] = useState(workerId)
  const w = workers.find(x => x.id === id)
  const [form, setForm] = useState({ contract_number: '', contract_date: '', contract_start: '', contract_end: '' })
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!w) return
    setForm({
      contract_number: w.contract_number ?? '',
      contract_date: w.contract_date ?? '',
      contract_start: w.contract_start ?? '',
      contract_end: w.contract_end ?? '',
    })
  }, [w])

  const sorted = useMemo(
    () => [...workers].filter(x => x.active || x.id === workerId).sort((a, b) => a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl')),
    [workers, workerId],
  )

  const save = async () => {
    if (!w) return toast.error('Wybierz osobę')
    if (form.contract_end && form.contract_start && form.contract_end < form.contract_start) return toast.error('Koniec umowy jest przed jej początkiem')
    setSaving(true)
    try {
      await api('/api/hr/attendance/workers', { method: 'PATCH', body: JSON.stringify({ ...w, ...form }) })
      if (file) await uploadWorkerFile(w.id, file, 'contract')
      toast.success(file ? 'Zapisano umowę z plikiem' : 'Zapisano umowę')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{workerId ? 'Umowa zlecenia' : 'Nowa umowa zlecenia'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Zleceniobiorca</Label>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger>
                <SelectValue placeholder="Wybierz osobę z kartoteki" />
              </SelectTrigger>
              <SelectContent>
                {sorted.map(x => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.last_name} {x.first_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Nie ma osoby na liście?{' '}
              <Link className="underline" href="/hr/attendance?tab=workers&add=1">
                Dodaj ją w kartotece
              </Link>
              .
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Numer umowy</Label>
              <Input value={form.contract_number} onChange={set('contract_number')} placeholder="np. UZ/12/2026" />
            </div>
            <div className="space-y-1.5">
              <Label>Data zawarcia</Label>
              <Input type="date" value={form.contract_date} onChange={set('contract_date')} />
            </div>
            <div className="space-y-1.5">
              <Label>Obowiązuje od</Label>
              <Input type="date" value={form.contract_start} onChange={set('contract_start')} />
            </div>
            <div className="space-y-1.5">
              <Label>Obowiązuje do (puste = bezterminowo)</Label>
              <Input type="date" value={form.contract_end} onChange={set('contract_end')} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Plik umowy (PDF, skan lub zdjęcie, do 20 MB)</Label>
            <input
              ref={input}
              type="file"
              accept=".pdf,image/*,.doc,.docx"
              className="hidden"
              onChange={e => setFile(e.target.files?.[0] ?? null)}
            />
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
                <Upload className="mr-1 h-4 w-4" /> Wybierz plik
              </Button>
              <span className="truncate text-sm text-muted-foreground">{file ? file.name : 'nie wybrano'}</span>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={saving || !w}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
