'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BellOff, BellRing, CheckCircle2, Download, FileText, Loader2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { isMonth } from '@/lib/bank/statement-files-core'
import { uploadStatementFile } from '@/lib/bank/statement-files-client'
import { monthLabel, monthRange, recentMonths } from '@/lib/months'
import { originalFileUrl } from '@/lib/storage/file-url'

interface Row {
  id: string
  label: string
  operations: boolean
  reminder: boolean
  due: boolean
  reminded_on: string | null
  files: { id: string; name: string; url: string | null; created_at: string }[]
}
interface Data {
  month: string
  accounts: Row[]
  accountant: boolean
  can_write: boolean
}

const plDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')

/** PDF zapisuje się pod czytelną nazwą (wyciag-z-banku-5387-2026-12.pdf); zdjęcie idzie w oryginale, nie jako podgląd. */
function downloadProps(f: Row['files'][number], label: string, month: string) {
  const url = f.url ?? ''
  if (!/\.pdf$/i.test(url)) return { href: originalFileUrl(url) }
  return { href: url, download: `wyciag-z-banku-${/…(\w+)$/.exec(label)?.[1] ?? 'rachunek'}-${month}.pdf` }
}

/**
 * „Wyciągi z banku dla księgowej”: miesiąc i lista rachunków. Przy każdym rachunku MT940 i historia operacji z MiSK,
 * a obok oryginalny wyciąg z banku (PDF), który wgrał klient; gdy go nie ma – „Wgraj wyciąg” i u księgowej „Przypomnij”.
 * onlyMissing: tylko rachunki bez wyciągu (Panel klienta → „Czego od Ciebie potrzebujemy”).
 */
export function BankStatementsCard({
  companyId,
  initialMonth,
  onlyMissing = false,
  reload = 0,
  onUploaded,
}: {
  companyId: string
  initialMonth?: string | null
  onlyMissing?: boolean
  reload?: number
  onUploaded?: () => void
}) {
  const [month, setMonth] = useState<string | null>(isMonth(initialMonth) ? initialMonth : null)
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadFor = useRef<string | null>(null)
  const lastRequest = useRef(0)

  // Wejście z powiadomienia na już otwartej stronie
  useEffect(() => {
    if (isMonth(initialMonth)) setMonth(initialMonth)
  }, [initialMonth])

  const load = useCallback(async () => {
    const n = ++lastRequest.current
    try {
      const r = await api<Data>(
        `/api/invoicing/bank/statements?company_id=${encodeURIComponent(companyId)}${month ? `&month=${month}` : ''}`,
      )
      if (n === lastRequest.current) setData(r)
    } catch (e) {
      if (n === lastRequest.current) toast.error((e as Error).message)
    }
  }, [companyId, month])
  useEffect(() => {
    void load()
  }, [load, reload])

  if (!data) return null
  const rows = onlyMissing ? data.accounts.filter(a => a.due) : data.accounts
  if (!rows.length) return null
  const shown = data.month
  const { from, to } = monthRange(shown)

  const act = async (id: string, run: () => Promise<unknown>, ok: string) => {
    setBusy(id)
    try {
      await run()
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const upload = async (files: FileList | null) => {
    const id = uploadFor.current
    const list = Array.from(files ?? [])
    if (!id || !list.length) return
    await act(
      id,
      async () => {
        for (const file of list) await uploadStatementFile({ companyId, month: shown, file, accountId: id })
        onUploaded?.()
      },
      data.accountant ? 'Wyciąg zapisany' : 'Dziękujemy! Wyciąg trafił do księgowej.',
    )
    if (fileInput.current) fileInput.current.value = ''
  }

  const post = (url: string, method: string, body: Record<string, unknown>) =>
    api(url, { method, body: JSON.stringify({ company_id: companyId, ...body }) })
  const exportUrl = (id: string, format: 'mt940' | 'pdf') =>
    `/api/invoicing/bank/mt940?company_id=${encodeURIComponent(companyId)}&bank_account_id=${id}&from=${from}&to=${to}&format=${format}`

  return (
    <Card id="wyciagi-z-banku">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4" /> Wyciągi z banku dla księgowej
          </CardTitle>
          {onlyMissing ? (
            <span className="text-sm text-muted-foreground">{monthLabel(shown)}</span>
          ) : (
            <select
              aria-label="Miesiąc wyciągów"
              className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
              value={shown}
              onChange={e => setMonth(e.target.value)}
            >
              {recentMonths(24).map(m => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <CardDescription>
          {data.accountant
            ? 'Oryginalny wyciąg z logo banku wgrywa klient, z każdego rachunku. Od 2. dnia miesiąca program przypomina mu codziennie.'
            : 'Zaloguj się do banku, pobierz wyciąg PDF za cały miesiąc z każdego rachunku i wgraj go tutaj. Księgowa potrzebuje go do 15. dnia miesiąca.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png,image/webp,.pdf"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={e => upload(e.target.files)}
        />
        <ul className="divide-y rounded-lg border">
          {rows.map(a => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
              <span className="min-w-40 flex-1 font-medium" data-no-i18n>
                {a.label}
              </span>
              {!onlyMissing && a.operations && (
                <>
                  <Button size="sm" variant="ghost" asChild>
                    <a href={exportUrl(a.id, 'mt940')} title="Plik MT940 z operacji zapisanych w MiSK">
                      <Download className="mr-1 h-3.5 w-3.5" /> MT940
                    </a>
                  </Button>
                  <Button size="sm" variant="ghost" asChild>
                    <a href={exportUrl(a.id, 'pdf')} title="Historia operacji z MiSK w PDF (nie jest dokumentem banku)">
                      <Download className="mr-1 h-3.5 w-3.5" /> Historia
                    </a>
                  </Button>
                </>
              )}
              {a.files.map(f => (
                <span key={f.id} className="inline-flex items-center">
                  <Button size="sm" variant="outline" asChild>
                    <a {...downloadProps(f, a.label, shown)} title={`${f.name} · ${plDate(f.created_at)}`}>
                      <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" /> Wyciąg z
                      banku
                    </a>
                  </Button>
                  {data.can_write && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      aria-label="Odepnij wyciąg"
                      title="Zły plik? Odepnij go – zostanie w Moich dokumentach"
                      disabled={busy !== null}
                      onClick={() =>
                        act(
                          a.id,
                          () =>
                            api(
                              `/api/invoicing/bank/statements?company_id=${encodeURIComponent(companyId)}&id=${f.id}`,
                              { method: 'DELETE' },
                            ),
                          'Wyciąg odpięty',
                        )
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </span>
              ))}
              {!a.files.length && !onlyMissing && (
                <span className="text-xs text-amber-700 dark:text-amber-400">Brak wyciągu z banku</span>
              )}
              {!a.files.length && data.can_write && (
                <>
                  {data.accountant && (
                    <Button
                      size="sm"
                      disabled={busy !== null}
                      title={a.reminded_on ? `Ostatnie przypomnienie: ${plDate(a.reminded_on)}` : undefined}
                      onClick={() =>
                        act(
                          a.id,
                          () =>
                            post('/api/invoicing/bank/statements/remind', 'POST', {
                              bank_account_id: a.id,
                              month: shown,
                            }),
                          'Przypomnienie wysłane do klienta',
                        )
                      }
                    >
                      <BellRing className="mr-1 h-3.5 w-3.5" /> Przypomnij
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={data.accountant ? 'outline' : 'default'}
                    disabled={busy !== null}
                    onClick={() => {
                      uploadFor.current = a.id
                      fileInput.current?.click()
                    }}
                  >
                    {busy === a.id ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="mr-1 h-3.5 w-3.5" />
                    )}
                    Wgraj wyciąg
                  </Button>
                </>
              )}
              {data.can_write && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  disabled={busy !== null}
                  aria-label={a.reminder ? 'Nie przypominaj o tym rachunku' : 'Przypominaj o tym rachunku'}
                  title={
                    a.reminder
                      ? 'Program przypomina o wyciągu z tego rachunku. Kliknij, żeby wyłączyć.'
                      : 'Przypomnienia wyłączone. Kliknij, żeby włączyć.'
                  }
                  onClick={() =>
                    act(
                      a.id,
                      async () => {
                        await post('/api/invoicing/bank/statements', 'PATCH', {
                          bank_account_id: a.id,
                          reminder: !a.reminder,
                        })
                        if (onlyMissing) onUploaded?.()
                      },
                      a.reminder ? 'Nie będziemy przypominać o tym rachunku' : 'Będziemy przypominać o tym rachunku',
                    )
                  }
                >
                  {a.reminder ? <BellRing className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
