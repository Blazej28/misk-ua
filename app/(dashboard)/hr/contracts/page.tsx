'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileSignature,
  FileText,
  Files,
  Loader2,
  PenLine,
  Plus,
  Send,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react'
import type { StampSource } from '@/components/stamps/stamp-pdf-dialog'
import { ST } from '@/lib/stamps/texts'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import type { Worker } from '@/lib/hr/attendance/types'
import { api } from '@/lib/http/client'
import { ContractEnd } from '@/components/hr/contract-end'
import { downloadWorkerFile, openWorkerFile, uploadWorkerFile } from '@/components/hr/worker-documents'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { contractLabel } from '@/lib/hr/contract-types'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ContractRegister } from '@/components/hr/contract-register'
import { EmploymentContracts } from '@/components/hr/employment-contracts'
import { SignReminders } from '@/components/hr/sign-reminders'
import { SIGN_LABELS, isSignPending, type SignStatus } from '@/lib/hr/contracts/sign'
import { InfoTip } from '@/components/personal/info-tip'
import { ContractEsignDialog, type EsignFile, type EsignMode } from '@/components/hr/contract-esign-dialog'
import { needsSignatureReview, signaturesLabel } from '@/lib/hr/contracts/esign'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

// Okna otwierane kliknięciem: kod pobiera się dopiero przy otwarciu
const StampPdfDialog = dynamic(
  () => import('@/components/stamps/stamp-pdf-dialog').then(m => ({ default: m.StampPdfDialog })),
  { ssr: false },
)
const DocumentsBulkUpload = dynamic(
  () => import('@/components/hr/documents-bulk-upload').then(m => ({ default: m.DocumentsBulkUpload })),
  { ssr: false },
)
const ContractGenerator = dynamic(
  () => import('@/components/hr/contract-generator').then(m => ({ default: m.ContractGenerator })),
  { ssr: false },
)

type ContractFile = EsignFile

const SIGN_TONE: Record<SignStatus, string> = {
  to_sign: 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  signed: 'border-orange-400 bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300',
  scanned: 'border-green-400 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300',
}

const sinceDays = (iso: string | null | undefined) =>
  iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)) : null

const isPdfFile = (f: { name: string; mime_type?: string | null }) =>
  f.mime_type === 'application/pdf' || /\.pdf$/i.test(f.name)

const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '-')

export default function ContractsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [workers, setWorkers] = useState<Worker[]>([])
  const [files, setFiles] = useState<ContractFile[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<{ workerId: string; signed?: boolean } | null>(null)
  const [bulk, setBulk] = useState(false)
  const [generate, setGenerate] = useState<string | null>(null)
  const [onlyPending, setOnlyPending] = useState(false)
  const [esign, setEsign] = useState<{ file: ContractFile; mode: EsignMode } | null>(null)
  const [removing, setRemoving] = useState<ContractFile | null>(null)
  const [stampSource, setStampSource] = useState<StampSource | null>(null)
  const [registerKey, setRegisterKey] = useState(0)

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('sign') === 'pending') setOnlyPending(true)
  }, [])

  const load = useCallback(async () => {
    if (!companyId) return
    const q = encodeURIComponent(companyId)
    const [ws, fs] = await Promise.allSettled([
      api<{ workers: Worker[] }>(`/api/hr/attendance/workers?companyId=${q}`),
      api<{ files: ContractFile[] }>(`/api/hr/attendance/documents?companyId=${q}&kind=contract`),
    ])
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
        .sort(
          (a, b) =>
            Number(b.active) - Number(a.active) ||
            a.last_name.localeCompare(b.last_name, 'pl') ||
            a.first_name.localeCompare(b.first_name, 'pl'),
        ),
    [workers, filesBy],
  )

  const pending = useMemo(() => workers.filter(w => w.active && isSignPending(w.contract_sign_status)), [workers])
  const shown = onlyPending ? mandates.filter(w => isSignPending(w.contract_sign_status)) : mandates

  const setSign = async (workerId: string, status: SignStatus | null) => {
    try {
      await api('/api/hr/contracts/signature', {
        method: 'PATCH',
        body: JSON.stringify({ worker_id: workerId, status }),
      })
      setWorkers(ws =>
        ws.map(w =>
          w.id === workerId ? { ...w, contract_sign_status: status, contract_sign_since: new Date().toISOString() } : w,
        ),
      )
      toast.success(status ? `Stan umowy: ${SIGN_LABELS[status].toLowerCase()}` : 'Nie pilnujemy podpisu tej umowy')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (f: ContractFile) => {
    try {
      await api(`/api/hr/attendance/documents?id=${f.id}`, { method: 'DELETE' })
      setFiles(fs => fs.filter(x => x.id !== f.id))
      toast.success('Usunięto plik umowy')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRemoving(null)
    }
  }

  const workerName = (id: string) => {
    const w = workers.find(x => x.id === id)
    return w ? `${w.first_name} ${w.last_name}` : ''
  }

  const acceptSigned = async (id: string) => {
    try {
      await api('/api/hr/contracts/esign', {
        method: 'POST',
        body: JSON.stringify({ action: 'accept', id }),
      })
      toast.success('Umowa zatwierdzona jako podpisana')
      load()
      setRegisterKey(k => k + 1)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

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
          <h1 className="text-3xl font-bold">
            Umowy{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Umowy z kartoteki z plikami i stanem podpisu, oraz umowy o pracę z wynagrodzeniem brutto (z nich liczy się
              lista płac)
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setGenerate('')} disabled={!companyId}>
            <FileSignature className="mr-2 h-4 w-4" />
            Wygeneruj umowę z szablonu
          </Button>
          <Button variant="outline" onClick={() => setBulk(true)} disabled={!companyId}>
            <Files className="mr-2 h-4 w-4" />
            Wgraj wiele umów
          </Button>
          <Button onClick={() => setEditing({ workerId: '' })} disabled={!companyId}>
            <Plus className="mr-2 h-4 w-4" />
            Nowa umowa
          </Button>
        </div>
      </div>

      {companyId && pending.length > 0 && (
        <SignReminders
          companyId={companyId}
          reloadKey={
            registerKey * 1000 + pending.length + pending.filter(w => w.contract_sign_status === 'signed').length * 100
          }
          onlyPending={onlyPending}
          onTogglePending={() => setOnlyPending(v => !v)}
        />
      )}

      {companyId && <ContractRegister companyId={companyId} reloadKey={registerKey} onChanged={load} />}

      {companyId && <EmploymentContracts companyId={companyId} />}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Umowy z kartoteki ({shown.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !shown.length ? (
            <p className="text-muted-foreground">
              Brak umów. Kliknij „Nowa umowa” albo uzupełnij numer i daty umowy w{' '}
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
                    <TableHead>Podpis</TableHead>
                    <TableHead>Plik umowy</TableHead>
                    <TableHead className="text-right">Akcje</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map(w => {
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
                        <TableCell className="whitespace-nowrap">{contractLabel(w.contract_type)}</TableCell>
                        <TableCell className="whitespace-nowrap">{d(w.contract_date)}</TableCell>
                        <TableCell className="whitespace-nowrap">{d(w.contract_start)}</TableCell>
                        <TableCell>
                          <ContractEnd end={w.contract_end} />
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="inline-flex items-center gap-1 rounded-md transition-opacity hover:opacity-75">
                                {w.contract_sign_status ? (
                                  <Badge
                                    variant="outline"
                                    className={`whitespace-nowrap ${SIGN_TONE[w.contract_sign_status]}`}
                                  >
                                    {SIGN_LABELS[w.contract_sign_status]}
                                    {isSignPending(w.contract_sign_status) &&
                                      (sinceDays(w.contract_sign_since) ?? 0) > 0 &&
                                      ` · ${sinceDays(w.contract_sign_since)} dni`}
                                  </Badge>
                                ) : (
                                  <span className="whitespace-nowrap text-sm text-muted-foreground">nie śledzimy</span>
                                )}
                                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                              <DropdownMenuItem onClick={() => setGenerate(w.id)}>
                                <FileSignature className="mr-2 h-4 w-4" /> Wygeneruj nową umowę z szablonu
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => setSign(w.id, 'to_sign')}>Do podpisu</DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setSign(w.id, 'signed')}>
                                <PenLine className="mr-2 h-4 w-4" /> Podpisana przez pracownika i właściciela
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setEditing({ workerId: w.id, signed: true })}>
                                <Upload className="mr-2 h-4 w-4" /> Wgraj skan podpisanej
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setSign(w.id, 'scanned')}>
                                <CheckCircle2 className="mr-2 h-4 w-4" /> Skan już jest w programie
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => setSign(w.id, null)}>
                                Nie pilnuj podpisu
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                        <TableCell>
                          {fs.length ? (
                            <div className="flex flex-col gap-1">
                              {fs.map(f => (
                                <div key={f.id} className="flex max-w-72 items-center gap-1">
                                  <button
                                    className="flex min-w-0 items-center gap-1.5 text-left text-sm hover:underline"
                                    onClick={() => open(f.id)}
                                  >
                                    <FileText
                                      className={`h-4 w-4 shrink-0 ${f.signed ? 'text-green-700 dark:text-green-400' : f.e_signatures ? 'text-amber-700 dark:text-amber-400' : 'text-blue-600'}`}
                                    />
                                    <span className="truncate">{f.name}</span>
                                  </button>
                                  {f.e_signatures ? (
                                    <Badge
                                      variant="outline"
                                      className={`shrink-0 whitespace-nowrap text-[11px] ${f.e_signatures >= 2 && !needsSignatureReview(f) ? SIGN_TONE.scanned : SIGN_TONE.to_sign}`}
                                    >
                                      {needsSignatureReview(f)
                                        ? 'Podpisy do sprawdzenia'
                                        : signaturesLabel(f.e_signatures)}
                                    </Badge>
                                  ) : (
                                    f.signed && (
                                      <span className="shrink-0 text-xs text-green-700 dark:text-green-400">
                                        podpisana
                                      </span>
                                    )
                                  )}
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className={`h-7 shrink-0 gap-1 px-2 text-xs hover:bg-accent ${!f.e_signatures && !f.signed ? 'border-primary/60 text-primary' : f.e_signatures === 1 ? 'border-amber-500/70 text-amber-700 dark:text-amber-400' : ''}`}
                                        aria-label="Działania na pliku"
                                      >
                                        {!f.e_signatures && !f.signed ? (
                                          <>
                                            <FileSignature className="h-3.5 w-3.5" /> Podpisz
                                          </>
                                        ) : f.e_signatures === 1 ? (
                                          <>
                                            <Send className="h-3.5 w-3.5" /> Przekaż
                                          </>
                                        ) : (
                                          'Opcje'
                                        )}
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                      <DropdownMenuItem onClick={() => open(f.id)}>
                                        <FileText className="mr-2 h-4 w-4" /> Otwórz
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() =>
                                          downloadWorkerFile(f.id).catch(e => toast.error((e as Error).message))
                                        }
                                      >
                                        <Download className="mr-2 h-4 w-4" /> Pobierz
                                      </DropdownMenuItem>
                                      {!f.e_signatures && !f.signed && (
                                        <DropdownMenuItem onClick={() => setEsign({ file: f, mode: 'sign' })}>
                                          <FileSignature className="mr-2 h-4 w-4" /> Podpisz Profilem Zaufanym
                                        </DropdownMenuItem>
                                      )}
                                      {!f.e_signatures && isPdfFile(f) && (
                                        <DropdownMenuItem
                                          onClick={() =>
                                            setStampSource({ kind: 'hr_document', id: f.id, name: f.name })
                                          }
                                        >
                                          <Stamp className="mr-2 h-4 w-4" /> {ST.menuItem}
                                        </DropdownMenuItem>
                                      )}
                                      {needsSignatureReview(f) && (
                                        <DropdownMenuItem onClick={() => acceptSigned(f.id)}>
                                          <CheckCircle2 className="mr-2 h-4 w-4" /> Zatwierdź jako podpisaną
                                        </DropdownMenuItem>
                                      )}
                                      {f.e_signatures === 1 && (
                                        <>
                                          <DropdownMenuItem onClick={() => setEsign({ file: f, mode: 'share' })}>
                                            <Send className="mr-2 h-4 w-4" /> Przekaż pracownikowi
                                          </DropdownMenuItem>
                                          <DropdownMenuItem onClick={() => setEsign({ file: f, mode: 'return' })}>
                                            <Upload className="mr-2 h-4 w-4" /> Wgraj wersję z podpisem pracownika
                                          </DropdownMenuItem>
                                        </>
                                      )}
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="text-red-600 focus:text-red-600"
                                        onClick={() => setRemoving(f)}
                                      >
                                        <Trash2 className="mr-2 h-4 w-4" /> Usuń plik
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">brak pliku</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setEditing({ workerId: w.id, signed: isSignPending(w.contract_sign_status) })
                              }
                            >
                              <Upload className="mr-1 h-4 w-4" />{' '}
                              {isSignPending(w.contract_sign_status) ? 'Wgraj skan' : fs.length ? 'Zmień' : 'Wgraj'}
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

      {generate !== null && companyId && (
        <ContractGenerator
          companyId={companyId}
          workers={workers}
          workerId={generate}
          onClose={() => setGenerate(null)}
          onSaved={documentId => {
            setGenerate(null)
            load()
            setRegisterKey(k => k + 1)
            if (documentId)
              toast('Umowa gotowa. Chcesz ją od razu podpisać Profilem Zaufanym?', {
                duration: 15_000,
                action: {
                  label: 'Podpisz Profilem Zaufanym',
                  onClick: () =>
                    setEsign({
                      file: {
                        id: documentId,
                        worker_id: generate ?? '',
                        name: 'umowa.pdf',
                        created_at: new Date().toISOString(),
                      },
                      mode: 'sign',
                    }),
                },
              })
          }}
        />
      )}

      {stampSource && companyId && (
        <StampPdfDialog
          companyId={companyId}
          source={stampSource}
          onClose={() => setStampSource(null)}
          onDone={() => load()}
        />
      )}

      {esign && (
        <ContractEsignDialog
          file={files.find(x => x.id === esign.file.id) ?? esign.file}
          mode={esign.mode}
          workerName={workerName((files.find(x => x.id === esign.file.id) ?? esign.file).worker_id)}
          onClose={() => setEsign(null)}
          onChanged={() => load()}
        />
      )}

      <AlertDialog open={!!removing} onOpenChange={o => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Usunąć ten plik umowy?</AlertDialogTitle>
            <AlertDialogDescription>
              „{removing?.name}”{removing?.e_signatures ? ` (${signaturesLabel(removing.e_signatures)})` : ''} zniknie z
              kartoteki na stałe. Inne wersje tej umowy zostają. Tego nie da się cofnąć.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => removing && remove(removing)}
            >
              Usuń
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {bulk && companyId && (
        <DocumentsBulkUpload
          mode="contracts"
          companyId={companyId}
          workers={workers}
          onClose={() => setBulk(false)}
          onSaved={() => load()}
        />
      )}

      {editing && (
        <ContractDialog
          workers={workers}
          workerId={editing.workerId}
          defaultSigned={editing.signed ?? false}
          onClose={() => setEditing(null)}
          onGenerate={id => {
            setEditing(null)
            setGenerate(id)
          }}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </div>
  )
}

/** Nowa umowa (plik): wybór osoby z kartoteki, numer, daty i plik umowy (PDF albo skan). */
function ContractDialog({
  workers,
  workerId,
  defaultSigned,
  onClose,
  onGenerate,
  onSaved,
}: {
  workers: Worker[]
  workerId: string
  defaultSigned: boolean
  onClose: () => void
  onGenerate: (workerId: string) => void
  onSaved: () => void
}) {
  const [id, setId] = useState(workerId)
  const w = workers.find(x => x.id === id)
  const [form, setForm] = useState({ contract_number: '', contract_date: '', contract_start: '', contract_end: '' })
  const [file, setFile] = useState<File | null>(null)
  const [signed, setSigned] = useState(defaultSigned)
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
    () =>
      [...workers]
        .filter(x => x.active || x.id === workerId)
        .sort((a, b) => a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl')),
    [workers, workerId],
  )

  const save = async () => {
    if (!w) return toast.error('Wybierz osobę')
    if (form.contract_end && form.contract_start && form.contract_end < form.contract_start)
      return toast.error('Koniec umowy jest przed jej początkiem')
    setSaving(true)
    try {
      await api('/api/hr/attendance/workers', { method: 'PATCH', body: JSON.stringify({ ...w, ...form }) })
      if (file) await uploadWorkerFile(w.id, file, 'contract', signed)
      toast.success(
        file
          ? signed
            ? 'Zapisano skan podpisanej umowy'
            : 'Zapisano umowę do podpisu, przypomnimy o skanie'
          : 'Zapisano umowę',
      )
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{workerId ? (defaultSigned ? 'Skan podpisanej umowy' : 'Umowa') : 'Nowa umowa'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {!defaultSigned && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-3 text-sm">
              <span className="text-muted-foreground">
                Nie masz jeszcze pliku umowy? Przygotuj ją z szablonu (zlecenie albo o pracę) i wpisz własną treść.
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => onGenerate(id)}>
                <FileSignature className="mr-1 h-4 w-4" /> Umowa z szablonu
              </Button>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Osoba</Label>
            <SearchableSelect
              aria-label="Osoba"
              value={id}
              onChange={setId}
              placeholder="Wybierz osobę z kartoteki"
              searchPlaceholder="Szukaj po imieniu lub nazwisku…"
              emptyText="Brak osoby o takim nazwisku"
              className={id ? '' : 'text-muted-foreground'}
              options={sorted.map(x => ({ value: x.id, label: `${x.last_name} ${x.first_name}` }))}
            />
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
              <Input
                aria-label="Numer umowy"
                value={form.contract_number}
                onChange={set('contract_number')}
                placeholder="np. UZ/12/2026"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Data zawarcia</Label>
              <Input
                aria-label="Data zawarcia"
                type="date"
                value={form.contract_date}
                onChange={set('contract_date')}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Obowiązuje od</Label>
              <Input
                aria-label="Obowiązuje od"
                type="date"
                value={form.contract_start}
                onChange={set('contract_start')}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Obowiązuje do (puste = bezterminowo)</Label>
              <Input
                aria-label="Obowiązuje do (puste = bezterminowo)"
                type="date"
                value={form.contract_end}
                onChange={set('contract_end')}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Plik umowy (PDF, skan lub zdjęcie, do 20 MB)</Label>
            <input
              aria-label="Plik umowy (PDF, skan lub zdjęcie, do 20 MB)"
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
            {file && (
              <label className="flex cursor-pointer items-start gap-2 pt-1 text-sm">
                <Checkbox className="mt-0.5" checked={signed} onCheckedChange={v => setSigned(v === true)} />
                <span>
                  To skan umowy podpisanej przez pracownika i właściciela
                  <span className="block text-xs text-muted-foreground">
                    {signed
                      ? 'Pilnowanie podpisu tej umowy się kończy.'
                      : 'Umowa dostanie stan „do podpisu” i przypomnienie co 7 dni, dopóki nie wgrasz skanu podpisanej.'}
                  </span>
                </span>
              </label>
            )}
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
