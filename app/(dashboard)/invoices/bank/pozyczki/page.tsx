'use client'

import { FIN_CURRENCY, FIN_LOCALE, FIN_T } from '@/lib/financing/financing-texts'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HandCoins, Link2, Loader2, Paperclip, Pencil, Plus, Trash2, Unlink, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from '@/lib/http/client'
import { InfoTip } from '@/components/personal/info-tip'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  FINANCING_KINDS,
  LENDER_TYPES,
  MAX_FINANCING_FILES,
  kindLabel,
  lenderTypeLabel,
  type FinancingKind,
  type LenderType,
} from '@/lib/financing/core'
import type { FinancingData, FinancingSummary, UnpinnedTx } from '@/lib/financing/store'

const money = (n: number, cur = 'UAH') =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`
const day = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(APP_LOCALE) : '')
const URL = '/api/invoicing/financing'

type Form = {
  id: string | null
  kind: FinancingKind
  lender_type: LenderType
  lender_name: string
  lender_nip: string
  match_hint: string
  agreed_amount: string
  interest_rate: string
  start_date: string
  repay_date: string
  notes: string
  tx_ids: string[]
}
const emptyForm = (): Form => ({
  id: null,
  kind: 'loan',
  lender_type: 'company',
  lender_name: '',
  lender_nip: '',
  match_hint: '',
  agreed_amount: '',
  interest_rate: '',
  start_date: '',
  repay_date: '',
  notes: '',
  tx_ids: [],
})

/** Ładna nazwa kontrahenta z wyciągu (bez adresu i form prawnych w środku). */
const cleanName = (s: string | null) =>
  (s ?? '')
    .replace(/\s+(UL\.?|ul\.)\s.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()

export default function FinancingPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [data, setData] = useState<FinancingData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [target, setTarget] = useState<string>('')
  const fileFor = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!cid) return
    setError(null)
    try {
      setData(await api<FinancingData>(`${URL}?company_id=${encodeURIComponent(cid)}`))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [cid])

  useEffect(() => {
    setData(null)
    setPicked(new Set())
    void load()
  }, [load])

  const post = (body: Record<string, unknown>) =>
    api<{ ok: boolean; id?: string; pinned?: number }>(URL, {
      method: 'POST',
      body: JSON.stringify({ company_id: cid, ...body }),
    })
  const run = async (key: string, fn: () => Promise<unknown>, msg = FIN_T.saved) => {
    setBusy(key)
    try {
      await fn()
      toast.success(msg)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // Podpowiedzi „przypnij do istniejącego wpisu”, pogrupowane
  const ready = useMemo(
    () => (data?.unpinned ?? []).filter(t => t.suggestion?.financing_id && t.suggestion.confident),
    [data],
  )

  const newFromTx = (txs: UnpinnedTx[]) => {
    const first = txs[0]
    const guess = first?.suggestion?.kind ?? 'loan'
    setForm({
      ...emptyForm(),
      kind: guess,
      lender_type: guess === 'own_contribution' ? 'owner' : guess === 'lending' ? 'shareholder' : 'company',
      lender_name: cleanName(first?.counterparty_name ?? ''),
      start_date: txs.map(t => t.booking_date).sort()[0] ?? '',
      tx_ids: txs.map(t => t.id),
    })
  }

  const edit = (f: FinancingSummary) =>
    setForm({
      id: f.id,
      kind: f.kind,
      lender_type: f.lender_type,
      lender_name: f.lender_name,
      lender_nip: f.lender_nip ?? '',
      match_hint: f.match_hint ?? '',
      agreed_amount: f.agreed_amount === null ? '' : String(f.agreed_amount),
      interest_rate: f.interest_rate === null ? '' : String(f.interest_rate),
      start_date: f.start_date ?? '',
      repay_date: f.repay_date ?? '',
      notes: f.notes ?? '',
      tx_ids: [],
    })

  const save = () => {
    if (!form) return
    if (!form.lender_name.trim()) return toast.error(FIN_T.errName)
    void run(
      'save',
      async () => {
        await post({ action: 'save', ...form })
        setForm(null)
        setPicked(new Set())
      },
      form.id ? FIN_T.savedChanges : FIN_T.added,
    )
  }

  const pinPicked = () => {
    const ids = [...picked]
    if (!ids.length) return toast.error(FIN_T.errPick)
    if (target === 'new') return newFromTx((data?.unpinned ?? []).filter(t => picked.has(t.id)))
    if (!target) return toast.error(FIN_T.errTarget)
    void run(
      'pin',
      async () => {
        await post({ action: 'pin', id: target, tx_ids: ids })
        setPicked(new Set())
      },
      FIN_T.pinned,
    )
  }

  const pinSuggested = () =>
    run(
      'suggested',
      async () => {
        const by = new Map<string, string[]>()
        for (const t of ready)
          by.set(t.suggestion!.financing_id!, [...(by.get(t.suggestion!.financing_id!) ?? []), t.id])
        for (const [id, txIds] of by) await post({ action: 'pin', id, tx_ids: txIds })
      },
      FIN_T.pinnedSuggested,
    )

  const upload = async (file: File) => {
    const id = fileFor.current
    if (!id) return
    if (file.size > 20 * 1024 * 1024) return toast.error(FIN_T.errFileSize)
    await run(
      `file:${id}`,
      async () => {
        const prep = await api<{ path: string; token: string }>(URL, {
          method: 'POST',
          body: JSON.stringify({ company_id: cid, action: 'prepare', id, file_name: file.name, size: file.size }),
        })
        const { error: e } = await (
          await browserSupabase()
        ).storage
          .from('invoice-attachments')
          .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/pdf' })
        if (e) throw new Error(FIN_T.errUpload(e.message))
        await post({
          action: 'add_file',
          id,
          path: prep.path,
          file_name: file.name,
          mime_type: file.type || 'application/pdf',
          size: file.size,
        })
      },
      FIN_T.fileAdded,
    )
  }

  const openFile = async (fileId: string) => {
    try {
      const { url } = await api<{ url: string }>(`${URL}?company_id=${encodeURIComponent(cid ?? '')}&file_id=${fileId}`)
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!activeCompany) return <div className="p-6 text-muted-foreground">{FIN_T.chooseCompany}</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <BankPageTabs />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">
          Pożyczki i użyczenia{' '}
          <InfoTip icon="help">
            Pieniądze, które wpłynęły na rachunek, a nie są zapłatą od klienta: pożyczki od firm, użyczenia od
            udziałowców i właściciela, wpłaty własne, dopłaty do kapitału. Do każdego wpisu dodasz do{' '}
            {MAX_FINANCING_FILES} plików umów i przypniesz wpływy oraz spłaty z wyciągu – program pokaże, ile jeszcze
            trzeba oddać. Przypięte operacje znikają z „Do rozliczenia” w Wyciągach. To nie jest kasa (gotówka) –
            pożyczka przelewem jest w banku.
          </InfoTip>
        </h1>
        <Button className="ml-auto" onClick={() => setForm(emptyForm())}>
          <Plus className="mr-1 h-4 w-4" /> {FIN_T.add}
        </Button>
      </div>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
      )}
      {!data && !error && (
        <div className="flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              [FIN_T.totalReceived, data.totals.received, ''],
              [FIN_T.totalRepaid, data.totals.repaid, ''],
              [FIN_T.outstanding, data.totals.outstanding, data.totals.outstanding > 0 ? 'text-amber-700' : ''],
            ].map(([label, v, cls]) => (
              <Card key={label as string}>
                <CardContent className="px-4 py-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className={`text-lg font-semibold tabular-nums ${cls}`}>{money(v as number)}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          {data.items.length === 0 && (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              Rejestr jest pusty. Kliknij „Dodaj pożyczkę / użyczenie” albo zaznacz wpływy poniżej i wybierz „Nowy wpis
              z zaznaczonych”.
            </p>
          )}

          {data.items.map(f => (
            <Card key={f.id}>
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  <HandCoins className="h-4 w-4 text-muted-foreground" />
                  {f.lender_name}
                  <Badge>{kindLabel(f.kind)}</Badge>
                  <Badge variant="outline">{lenderTypeLabel(f.lender_type)}</Badge>
                  <span className="ml-auto flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => edit(f)} title={FIN_T.edit}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title={FIN_T.del}
                      disabled={busy === `del:${f.id}`}
                      onClick={() => {
                        if (window.confirm(FIN_T.delConfirm))
                          void run(`del:${f.id}`, () => post({ action: 'delete', id: f.id }), FIN_T.deleted)
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-x-6 gap-y-1">
                  <span>
                    {FIN_T.received}: <b className="tabular-nums">{money(f.received, f.currency)}</b>
                  </span>
                  <span>
                    {FIN_T.repaid}: <b className="tabular-nums">{money(f.repaid, f.currency)}</b>
                  </span>
                  <span>
                    {FIN_T.outstanding}:{' '}
                    <b className={`tabular-nums ${f.outstanding > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {money(f.outstanding, f.currency)}
                    </b>
                  </span>
                  {f.agreed_amount !== null && (
                    <span className="text-muted-foreground">{FIN_T.agreed(money(f.agreed_amount))}</span>
                  )}
                  {f.interest_rate !== null && (
                    <span className="text-muted-foreground">{FIN_T.interest(f.interest_rate)}</span>
                  )}
                  {f.repay_date && <span className="text-muted-foreground">{FIN_T.repayBy(day(f.repay_date))}</span>}
                </div>
                {f.notes && <p className="text-muted-foreground">{f.notes}</p>}

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">
                    {FIN_T.files} ({f.files.length}/{MAX_FINANCING_FILES}):
                  </span>
                  {f.files.map(x => (
                    <span key={x.id} className="inline-flex items-center gap-1 rounded border px-2 py-0.5">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 hover:underline"
                        onClick={() => openFile(x.id)}
                      >
                        <Paperclip className="h-3.5 w-3.5" /> {x.file_name}
                      </button>
                      <button
                        type="button"
                        title={FIN_T.removeFile}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => {
                          if (window.confirm(FIN_T.removeFileConfirm))
                            void run(
                              `rmf:${x.id}`,
                              () => post({ action: 'remove_file', file_id: x.id }),
                              FIN_T.fileRemoved,
                            )
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                  {f.files.length < MAX_FINANCING_FILES && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === `file:${f.id}`}
                      onClick={() => {
                        fileFor.current = f.id
                        fileInput.current?.click()
                      }}
                    >
                      {busy === `file:${f.id}` ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="mr-1 h-4 w-4" />
                      )}{' '}
                      {FIN_T.addFile}
                    </Button>
                  )}
                </div>

                {f.txs.length > 0 ? (
                  <div className="divide-y rounded-md border">
                    {[...f.txs].reverse().map(t => (
                      <div key={t.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                        <span className="w-24 text-muted-foreground">{day(t.booking_date)}</span>
                        <span className="min-w-0 flex-1 truncate">{t.title || t.counterparty_name}</span>
                        <span className={`tabular-nums ${t.amount > 0 ? 'text-emerald-700' : 'text-destructive'}`}>
                          {t.amount > 0 ? '+' : ''}
                          {money(t.amount, t.currency ?? FIN_CURRENCY)}
                        </span>
                        <span className="w-20 text-xs text-muted-foreground">
                          {t.amount > 0 ? FIN_T.txReceived : FIN_T.txRepay}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          title={FIN_T.unpin}
                          disabled={busy === `un:${t.id}`}
                          onClick={() =>
                            run(`un:${t.id}`, () => post({ action: 'unpin', tx_id: t.id }), FIN_T.unpinned)
                          }
                        >
                          <Unlink className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-muted-foreground">{FIN_T.noTxs}</p>
                )}
              </CardContent>
            </Card>
          ))}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                Nieprzypięte wpływy ({data.unpinned.length}){' '}
                <InfoTip>
                  Wpływy z wyciągu, które nie są rozliczone z fakturą ani z niczym innym (bez przelewów między
                  rachunkami firmy), oraz wydatki do osób z rejestru (spłaty). Zaznacz je i przypnij do pożyczki, albo
                  utwórz z nich nowy wpis. Zapłaty od klientów rozliczysz w „Wyciągi bankowe”.
                </InfoTip>
                {ready.length > 0 && (
                  <Button size="sm" className="ml-auto" disabled={busy === 'suggested'} onClick={pinSuggested}>
                    {busy === 'suggested' ? (
                      <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="mr-1 h-4 w-4" />
                    )}{' '}
                    {FIN_T.pinSuggested(ready.length)}
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {data.unpinned.length === 0 ? (
                <p className="text-muted-foreground">{FIN_T.allPinned}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">{FIN_T.picked(picked.size)}</span>
                    <Select value={target} onValueChange={setTarget}>
                      <SelectTrigger className="h-8 w-[260px]">
                        <SelectValue placeholder={FIN_T.pinTo} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="new">{FIN_T.newFromPicked}</SelectItem>
                        {data.items.map(f => (
                          <SelectItem key={f.id} value={f.id}>
                            {f.lender_name} – {kindLabel(f.kind).toLowerCase()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button size="sm" variant="outline" disabled={!picked.size || busy === 'pin'} onClick={pinPicked}>
                      {busy === 'pin' ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Link2 className="mr-1 h-4 w-4" />
                      )}{' '}
                      {FIN_T.pin}
                    </Button>
                  </div>
                  <div className="divide-y rounded-md border">
                    {data.unpinned.map(t => (
                      <label
                        key={t.id}
                        className="flex cursor-pointer flex-wrap items-center gap-3 px-3 py-2 hover:bg-muted/40"
                      >
                        <Checkbox
                          checked={picked.has(t.id)}
                          onCheckedChange={v => {
                            const n = new Set(picked)
                            if (v) n.add(t.id)
                            else n.delete(t.id)
                            setPicked(n)
                          }}
                        />
                        <span className="w-24 text-muted-foreground">{day(t.booking_date)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{t.title || '—'}</span>
                          <span className="block truncate text-xs text-muted-foreground">{t.counterparty_name}</span>
                        </span>
                        {t.suggestion && (
                          <Badge variant="secondary" title={t.suggestion.reason}>
                            {t.suggestion.financing_id
                              ? `→ ${t.suggestion.lender_name}`
                              : FIN_T.looksLike(kindLabel(t.suggestion.kind).toLowerCase())}
                          </Badge>
                        )}
                        <span className={`tabular-nums ${t.amount > 0 ? 'text-emerald-700' : 'text-destructive'}`}>
                          {t.amount > 0 ? '+' : ''}
                          {money(t.amount, t.currency ?? FIN_CURRENCY)}
                        </span>
                      </label>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void upload(f)
        }}
      />

      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? FIN_T.dialogEdit : FIN_T.dialogNew}</DialogTitle>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{FIN_T.fKind}</Label>
                <Select value={form.kind} onValueChange={v => setForm({ ...form, kind: v as FinancingKind })}>
                  <SelectTrigger aria-label="Rodzaj">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FINANCING_KINDS.map(k => (
                      <SelectItem key={k.key} value={k.key}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fFrom}</Label>
                <Select
                  value={form.lender_type}
                  onValueChange={v => setForm({ ...form, lender_type: v as LenderType })}
                >
                  <SelectTrigger aria-label="Od kogo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LENDER_TYPES.map(k => (
                      <SelectItem key={k.key} value={k.key}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{FIN_T.fName}</Label>
                <Input
                  aria-label={FIN_T.fName}
                  value={form.lender_name}
                  onChange={e => setForm({ ...form, lender_name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fNip}</Label>
                <Input
                  aria-label={FIN_T.fNip}
                  value={form.lender_nip}
                  onChange={e => setForm({ ...form, lender_nip: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fHint}</Label>
                <Input
                  aria-label="Słowo w tytule przelewu (opcjonalnie)"
                  value={form.match_hint}
                  placeholder={FIN_T.fHintPh}
                  onChange={e => setForm({ ...form, match_hint: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fAgreed}</Label>
                <Input
                  aria-label="Kwota z umowy (грн)"
                  inputMode="decimal"
                  value={form.agreed_amount}
                  onChange={e => setForm({ ...form, agreed_amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fRate}</Label>
                <Input
                  aria-label="Oprocentowanie (% rocznie)"
                  inputMode="decimal"
                  value={form.interest_rate}
                  placeholder={FIN_T.fRatePh}
                  onChange={e => setForm({ ...form, interest_rate: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fStart}</Label>
                <Input
                  aria-label="Data umowy"
                  type="date"
                  value={form.start_date}
                  onChange={e => setForm({ ...form, start_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{FIN_T.fRepay}</Label>
                <Input
                  aria-label="Termin spłaty"
                  type="date"
                  value={form.repay_date}
                  onChange={e => setForm({ ...form, repay_date: e.target.value })}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>{FIN_T.fNotes}</Label>
                <Textarea
                  aria-label={FIN_T.fNotes}
                  rows={2}
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                />
              </div>
              {form.tx_ids.length > 0 && (
                <p className="text-sm text-muted-foreground sm:col-span-2">{FIN_T.willPin(form.tx_ids.length)}</p>
              )}
              {!form.id && (
                <p className="text-xs text-muted-foreground sm:col-span-2">{FIN_T.filesLater(MAX_FINANCING_FILES)}</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {FIN_T.cancel}
            </Button>
            <Button disabled={busy === 'save'} onClick={save}>
              {busy === 'save' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} {FIN_T.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
