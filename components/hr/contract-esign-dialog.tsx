'use client'

/**
 * Podpis umowy Profilem Zaufanym (Kadry → Umowy).
 *  - „Podpisz Profilem Zaufanym”: jeden przycisk pobiera PDF i otwiera gov.pl → wybierz podpisany plik, zapisuje się od razu (wersja z 1 podpisem),
 *  - „Przekaż pracownikowi”: link (14 dni), e-mail z umową w załączniku albo WhatsApp; pracownik odsyła wersję z 2 podpisami,
 *  - „Wgraj wersję z podpisem pracownika”: gdy pracownik odesłał plik inną drogą.
 * Profil Zaufany nie ma API dla firm, więc podpis zawsze składa człowiek na gov.pl.
 */
import { APP_LOCALE } from '@/lib/country'
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, FileSignature, Loader2, Mail, MessageCircle, Send, Upload } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { downloadWorkerFile } from '@/components/hr/worker-documents'
import { needsSignatureReview, waPhone } from '@/lib/hr/contracts/esign'
import { PODPIS_ZAUFANY_URL, openSigner } from '@/lib/gov/open-signer'

export interface EsignFile {
  id: string
  worker_id: string
  name: string
  mime_type?: string | null
  signed?: boolean
  e_signatures?: number | null
  signed_from_id?: string | null
  share_expires_at?: string | null
  created_at: string
}

export type EsignMode = 'sign' | 'share' | 'return'

async function uploadSigned(sourceId: string, file: File): Promise<EsignFile> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 20 MB')
  const prep = await api<{ path: string; token: string }>('/api/hr/contracts/esign', {
    method: 'POST',
    body: JSON.stringify({ action: 'prepare', id: sourceId, file_name: file.name, size: file.size }),
  })
  const { error } = await (
    await browserSupabase()
  ).storage
    .from('invoice-attachments')
    .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
  const r = await api<{ file: EsignFile }>('/api/hr/contracts/esign', {
    method: 'POST',
    body: JSON.stringify({
      action: 'confirm',
      id: sourceId,
      path: prep.path,
      file_name: file.name,
      mime_type: file.type,
      size: file.size,
    }),
  })
  return r.file
}

export function ContractEsignDialog({
  file: initial,
  mode: initialMode,
  workerName,
  onClose,
  onChanged,
}: {
  file: EsignFile
  mode: EsignMode
  workerName: string
  onClose: () => void
  onChanged: () => void
}) {
  const [file, setFile] = useState(initial)
  const [mode, setMode] = useState(initialMode)
  const [signed, setSigned] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  // dane pliku z listy mogą dojść później (np. zaraz po wygenerowaniu umowy)
  useEffect(() => {
    setFile(f => (f.id === initial.id ? initial : f))
  }, [initial])

  const downloadAndSign = async () => {
    setDownloading(true)
    try {
      await downloadWorkerFile(file.id, true)
      openSigner()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDownloading(false)
    }
  }

  const upload = async (signed: File | null) => {
    if (!signed) return
    setBusy(true)
    try {
      const saved = await uploadSigned(file.id, signed)
      onChanged()
      if (needsSignatureReview(saved)) {
        toast.warning(
          'Plik zapisany, ale program nie potwierdził, że to ta sama umowa. Sprawdź podpisy i zatwierdź go w „Opcje”.',
          { duration: 12_000 },
        )
        onClose()
      } else if ((saved.e_signatures ?? 0) >= 2) {
        toast.success('Zapisano umowę z dwoma podpisami. Obie wersje są przy umowie.')
        onClose()
      } else {
        toast.success('Zapisano umowę z Twoim podpisem. Teraz przekaż ją pracownikowi.')
        setFile(saved)
        setSigned(null)
        setMode('share')
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const title =
    mode === 'sign'
      ? 'Podpisz Profilem Zaufanym'
      : mode === 'share'
        ? 'Przekaż pracownikowi do podpisu'
        : 'Wgraj wersję z podpisem pracownika'

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="break-all">
            {workerName} · {file.name}
          </DialogDescription>
        </DialogHeader>

        {mode === 'share' ? (
          <SharePanel file={file} onUploadInstead={() => setMode('return')} onChanged={onChanged} />
        ) : (
          <div className="min-w-0 space-y-3">
            {mode === 'sign' && (
              <>
                <div className="min-w-0 rounded-lg border p-3 space-y-2">
                  <p className="text-sm font-medium">1. Podpisz na gov.pl</p>
                  <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
                    <li>Kliknij przycisk niżej: pobierze się PDF umowy i otworzy podpis.gov.pl.</li>
                    <li>Przeciągnij tam pobrany PDF albo użyj „Wybierz dokument z dysku”.</li>
                    <li>„Podpisz” → „Podpis zaufany” → zaloguj się Profilem Zaufanym i potwierdź kodem.</li>
                    <li>Kliknij „Pobierz” – zapisze się plik z podpisem (PDF albo XML).</li>
                  </ol>
                  <Button
                    className="w-full h-auto min-h-9 whitespace-normal py-2"
                    disabled={downloading}
                    onClick={downloadAndSign}
                  >
                    {downloading ? (
                      <Loader2 className="h-4 w-4 mr-2 shrink-0 animate-spin" />
                    ) : (
                      <FileSignature className="h-4 w-4 mr-2 shrink-0" />
                    )}
                    Pobierz umowę i otwórz gov.pl
                  </Button>
                  <a
                    href={PODPIS_ZAUFANY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center text-sm underline"
                  >
                    Strona gov.pl się nie otworzyła? Otwórz ją tutaj
                    <ExternalLink className="h-3 w-3 ml-1 shrink-0" />
                  </a>
                </div>
              </>
            )}
            {mode === 'return' && (
              <p className="text-sm text-muted-foreground">
                Pracownik odesłał podpisany plik mailem albo komunikatorem? Wgraj go tutaj. Program sprawdzi, czy plik
                ma dwa podpisy, i zapisze go obok wersji z jednym podpisem.
              </p>
            )}
            <div className="min-w-0 rounded-lg border p-3 space-y-2">
              <p className="text-sm font-medium">
                {mode === 'sign' ? '2. Wgraj podpisany plik (zapisze się od razu)' : 'Plik z dwoma podpisami'}
              </p>
              <input
                ref={input}
                type="file"
                accept=".pdf,.xml,application/pdf,application/xml,text/xml"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0] ?? null
                  setSigned(f)
                  void upload(f)
                }}
              />
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => input.current?.click()}
                  disabled={busy}
                >
                  <Upload className="mr-1 h-4 w-4" /> Wybierz plik
                </Button>
                <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={signed?.name}>
                  {signed ? signed.name : 'nie wybrano'}
                </span>
              </div>
              <Button className="w-full" onClick={() => upload(signed)} disabled={!signed || busy}>
                {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Check className="h-4 w-4 mr-2" />} Zapisz
                podpisaną umowę
              </Button>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Zamknij
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SharePanel({
  file,
  onUploadInstead,
  onChanged,
}: {
  file: EsignFile
  onUploadInstead: () => void
  onChanged: () => void
}) {
  const [link, setLink] = useState<{ url: string; message: string; expires_at: string; phone: string | null } | null>(
    null,
  )
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    api<{ url: string; message: string; expires_at: string; phone: string | null }>('/api/hr/contracts/esign', {
      method: 'POST',
      body: JSON.stringify({ action: 'share', id: file.id }),
    })
      .then(r => {
        setLink(r)
        setPhone(r.phone ?? '')
        onChanged()
      })
      .catch(e => setError((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id])

  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.message)
      toast.success('Skopiowano wiadomość z linkiem')
    } catch {
      toast.error('Nie udało się skopiować, zaznacz link ręcznie')
    }
  }

  const sendEmail = async () => {
    setSending(true)
    try {
      await api('/api/hr/contracts/esign', {
        method: 'POST',
        body: JSON.stringify({ action: 'share', id: file.id, email }),
      })
      toast.success(`Wysłano umowę na ${email}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!link) return <Loader2 className="h-5 w-5 animate-spin" />
  const wa = `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(link.message)}`

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-sm text-muted-foreground">
        Pracownik otworzy link, pobierze umowę z Twoim podpisem, podpisze ją swoim Profilem Zaufanym na gov.pl i wgra z
        powrotem. Dostaniesz powiadomienie, a przy umowie pojawi się wersja z dwoma podpisami. Link jest ważny do{' '}
        {new Date(link.expires_at).toLocaleDateString(APP_LOCALE)}.
      </p>
      <div className="min-w-0 rounded-lg border p-3 space-y-2">
        <Label>Link</Label>
        <div className="flex min-w-0 gap-2">
          <Input aria-label="Link" className="min-w-0" readOnly value={link.url} onFocus={e => e.target.select()} />
          <Button variant="outline" className="shrink-0" onClick={copy} title="Kopiuj wiadomość z linkiem">
            <Copy className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="min-w-0 rounded-lg border p-3 space-y-2">
        <Label htmlFor="esign-email">E-mail pracownika</Label>
        <div className="flex min-w-0 gap-2">
          <Input
            className="min-w-0"
            id="esign-email"
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="np. jan@example.com"
          />
          <Button className="shrink-0" onClick={sendEmail} disabled={!email || sending}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            <span className="ml-1 hidden sm:inline">Wyślij</span>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">W mailu idzie link i umowa w załączniku.</p>
      </div>
      <div className="min-w-0 rounded-lg border p-3 space-y-2">
        <Label htmlFor="esign-phone">WhatsApp</Label>
        <div className="flex min-w-0 gap-2">
          <Input
            className="min-w-0"
            id="esign-phone"
            value={phone}
            onChange={e => setPhone(e.target.value)}
            placeholder="numer telefonu"
          />
          <Button asChild variant="outline" className="shrink-0">
            <a href={wa} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="h-4 w-4" />
              <span className="ml-1 hidden sm:inline">WhatsApp</span>
            </a>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Otworzy się WhatsApp z gotową wiadomością i linkiem do umowy.</p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="h-auto w-full justify-start whitespace-normal py-2 text-left"
        onClick={onUploadInstead}
      >
        <Send className="mr-1 h-4 w-4 shrink-0" /> Pracownik odesłał plik inaczej? Wgraj wersję z dwoma podpisami
      </Button>
    </div>
  )
}
