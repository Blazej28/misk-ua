'use client'

/**
 * Link dla pracownika z Kadry → Umowy („Przekaż pracownikowi”). Pracownik bez konta w aplikacji
 * pobiera umowę podpisaną już przez firmę, podpisuje ją Profilem Zaufanym na gov.pl i wgrywa
 * podpisany plik. Firma dostaje wersję z dwoma podpisami (obie wersje zostają w kartotece).
 */
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileSignature, Loader2, Upload } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'
import { PODPIS_ZAUFANY_URL, openSigner } from '@/lib/gov/open-signer'

type Info = {
  company_name: string
  worker_name: string
  file_name: string
  signatures: number
  expires_at: string
  download_url: string | null
  returned_at: string | null
}

export default function ContractSignLinkPage() {
  const token = useParams().token as string
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [done, setDone] = useState(false)

  const load = useCallback(() => {
    fetch(`/api/public/contract-sign/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async r => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.error || 'Link nie istnieje')
        setInfo(data)
      })
      .catch(e => setError((e as Error).message))
  }, [token])

  useEffect(() => {
    if (token) load()
  }, [token, load])

  const post = async (payload: Record<string, unknown>) => {
    const r = await fetch(`/api/public/contract-sign/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(data.error || 'Coś poszło nie tak, spróbuj jeszcze raz')
    return data
  }

  const send = async (file: File | null) => {
    if (!file) return
    setBusy(true)
    setUploadError('')
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 20 MB')
      const prep = await post({ action: 'prepare', file_name: file.name, size: file.size })
      const { error: upErr } = await createClient()
        .storage.from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
      if (upErr) throw new Error(`Nie udało się wysłać pliku: ${upErr.message}`)
      await post({ action: 'confirm', path: prep.path, file_name: file.name, mime_type: file.type, size: file.size })
      setDone(true)
    } catch (e) {
      setUploadError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-muted/40 flex items-start sm:items-center justify-center p-4">
      <Card className="w-full min-w-0 max-w-xl overflow-hidden">
        <CardHeader>
          <CardTitle>Umowa do podpisu Profilem Zaufanym</CardTitle>
          <CardDescription>
            {info
              ? `${info.company_name} przesyła umowę dla: ${info.worker_name}.`
              : 'Podpis jest bezpłatny i zajmuje kilka minut.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : !info ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : done || info.returned_at ? (
            <div className="text-center space-y-2 py-4">
              <CheckCircle2 className="h-12 w-12 text-green-700 dark:text-green-400 mx-auto" />
              <p className="font-semibold">Dziękujemy, podpisana umowa jest już w firmie</p>
              <p className="text-sm text-muted-foreground">
                Zachowaj pobrany podpisany plik u siebie. Możesz zamknąć tę stronę.
              </p>
            </div>
          ) : (
            <div className="min-w-0 space-y-3">
              <div className="min-w-0 rounded-lg border p-3 space-y-2">
                <p className="text-sm font-medium">1. Pobierz umowę</p>
                <p className="text-sm text-muted-foreground">
                  <span className="break-all">Plik „{info.file_name}”</span> ma już podpis firmy. Zapisz go na
                  komputerze albo w telefonie.
                </p>
                <Button asChild variant="outline" className="w-full" disabled={!info.download_url}>
                  <a href={info.download_url ?? '#'} download={info.file_name} onClick={() => openSigner()}>
                    <Download className="h-4 w-4 mr-2" /> Pobierz umowę i przejdź do podpisu
                  </a>
                </Button>
              </div>
              <div className="min-w-0 rounded-lg border p-3 space-y-2">
                <p className="text-sm font-medium">2. Podpisz ją na gov.pl</p>
                <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
                  <li>
                    Na komputerze podpis.gov.pl otworzy się samo po pobraniu. Na telefonie kliknij przycisk niżej.
                  </li>
                  <li>Dodaj pobrany plik: przeciągnij go na stronę albo „Wybierz dokument z dysku”.</li>
                  <li>
                    Kliknij „Podpisz”, wybierz „Podpis zaufany” i zaloguj się Profilem Zaufanym (bank, aplikacja
                    mObywatel albo login i hasło).
                  </li>
                  <li>Potwierdź podpis kodem z SMS-a albo w aplikacji.</li>
                  <li>Kliknij „Pobierz” – zapisze się plik z Twoim podpisem.</li>
                </ol>
                <Button asChild variant="outline" className="w-full h-auto min-h-9 whitespace-normal py-2">
                  <a href={PODPIS_ZAUFANY_URL} target="_blank" rel="noopener noreferrer">
                    <FileSignature className="h-4 w-4 mr-2 shrink-0" /> Podpisz Profilem Zaufanym na gov.pl
                    <ExternalLink className="h-3 w-3 ml-2 shrink-0" />
                  </a>
                </Button>
              </div>
              <div className="min-w-0 rounded-lg border p-3 space-y-2">
                <p className="text-sm font-medium">3. Wgraj podpisany plik (wyśle się od razu)</p>
                <Input
                  className="min-w-0 w-full"
                  type="file"
                  accept=".pdf,.xml,application/pdf,application/xml,text/xml"
                  disabled={busy}
                  onChange={e => {
                    const f = e.target.files?.[0] ?? null
                    setFile(f)
                    void send(f)
                  }}
                />
                {uploadError && <p className="text-sm text-red-600">{uploadError}</p>}
                <Button onClick={() => send(file)} disabled={!file || busy} className="w-full">
                  {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}{' '}
                  Wyślij podpisaną umowę
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Link jest ważny do {new Date(info.expires_at).toLocaleDateString(APP_LOCALE)}. Nie masz Profilu
                Zaufanego? Załóż go na gov.pl przez bank albo podpisz umowę odręcznie i oddaj ją w firmie.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
