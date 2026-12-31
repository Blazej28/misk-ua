'use client'

/**
 * Link dla pracownika z Kadry → Pracownicy → „Historia ubezpieczeń” („Poproś pracownika”). Pracownik bez konta
 * wgrywa wydruk z eZUS („Dane z konta ubezpieczonego”) albo zdjęcie świadectw pracy; AI odczytuje okresy
 * ubezpieczenia i zapisuje je w kartotece (plik nie jest przechowywany).
 */
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Upload } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Info = { company_name: string; first_name: string; expires_at: string; completed_at: string | null }

export default function InsuranceHistoryLinkPage() {
  const token = useParams().token as string
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [done, setDone] = useState<number | null>(null)

  const load = useCallback(() => {
    fetch(`/api/public/insurance-history/${encodeURIComponent(token)}`, { cache: 'no-store' })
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

  const send = async () => {
    if (!file) return
    setBusy(true)
    setUploadError('')
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 4 MB')
      const fd = new FormData()
      fd.append('file', file)
      const r = await fetch(`/api/public/insurance-history/${encodeURIComponent(token)}`, { method: 'POST', body: fd })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || 'Coś poszło nie tak, spróbuj jeszcze raz')
      setDone(Number(data.periods ?? 0))
    } catch (e) {
      setUploadError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-start justify-center bg-muted/40 p-4 sm:items-center">
      <Card className="w-full min-w-0 max-w-xl overflow-hidden">
        <CardHeader>
          <CardTitle>Historia ubezpieczeń</CardTitle>
          <CardDescription>
            {info
              ? `${info.company_name} prosi${info.first_name ? `, ${info.first_name},` : ''} o okresy Twoich ubezpieczeń – raz, żeby przy zwolnieniu lekarskim od razu wiedzieć, od kiedy należy się wynagrodzenie chorobowe.`
              : 'Przekazanie jest dobrowolne.'}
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
          ) : done !== null ? (
            <div className="space-y-2 py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-green-700 dark:text-green-400" />
              <p className="font-semibold">
                Dziękujemy, przekazano {done} {done === 1 ? 'okres' : 'okresy'} ubezpieczenia
              </p>
              <p className="text-sm text-muted-foreground">
                Plik nie został zapisany – firma widzi tylko daty okresów. Możesz zamknąć tę stronę.
              </p>
            </div>
          ) : (
            <div className="min-w-0 space-y-3">
              {info.completed_at && (
                <p className="text-sm text-muted-foreground">
                  Historia została już przekazana. Możesz wgrać kolejny plik, np. brakujące świadectwo pracy.
                </p>
              )}
              <div className="space-y-2 rounded-lg border p-3">
                <p className="text-sm font-medium">1. Pobierz wydruk z eZUS</p>
                <p className="text-sm text-muted-foreground">
                  Zaloguj się na eZUS (PUE ZUS), otwórz dane z konta ubezpieczonego (okresy ubezpieczeń) i zapisz je
                  jako PDF. Zamiast tego możesz zrobić zdjęcie świadectw pracy.
                </p>
                <Button asChild variant="outline" className="w-full">
                  <a href="https://www.zus.pl" target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-2 h-4 w-4" /> Otwórz eZUS
                  </a>
                </Button>
              </div>
              <div className="space-y-2 rounded-lg border p-3">
                <p className="text-sm font-medium">2. Wgraj plik</p>
                <Input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={e => setFile(e.target.files?.[0] ?? null)}
                />
                {uploadError && <p className="text-sm text-destructive">{uploadError}</p>}
                <Button className="w-full" disabled={!file || busy} onClick={send}>
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}{' '}
                  Wyślij
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Przekazanie jest dobrowolne. Zapisujemy tylko daty okresów ubezpieczenia i nazwy płatników, plik nie
                jest przechowywany.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
