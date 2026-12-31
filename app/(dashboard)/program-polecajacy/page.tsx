'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Gift, Loader2, MessageCircle, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { REF_LOCALE, REF_TEXTS as T, fmtMoney } from '@/lib/referral-program/texts'
import { shortCompanyName } from '@/lib/email/signature'
import { useAuth } from '@/lib/auth'
import { ReferralQrCodes } from '@/components/referral/referral-qr-codes'
import { OfficeReferralInfo } from '@/components/referral/office-referral-info'

interface Summary {
  settings: { enabled: boolean; l1Pct: number; l2Pct: number; l3Pct: number; discountPct: number }
  partner: { pct: number; months: number; since: string | null } | null
  code: string
  link: string
  waLink: string | null
  waShare: string | null
  waNumber: string | null
  blocked: boolean
  isCompany: boolean
  as: string
  identities: { key: string; label: string; isCompany: boolean }[]
  balance: { earned: number; used: number; balance: number }
  companyCredit: { earned: number; used: number; balance: number } | null
  currency: string
  level1: {
    partnerUntil: string | null
    name: string
    kind: 'company' | 'office'
    since: string
    status: 'active' | 'blocked'
    amount: number
    lastMonth: number
  }[]
  level2: { kind: 'company' | 'office'; amount: number }[]
  level3: { kind: 'company' | 'office'; amount: number }[]
  months: { month: string; l1: number; l2: number; l3: number; used: number }[]
}

const kindLabel = (k: string) => (k === 'office' ? T.kindOffice : T.kindCompany)
const date = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString(REF_LOCALE)
const monthLabel = (m: string) =>
  new Date(m + '-15T12:00:00Z').toLocaleDateString(REF_LOCALE, { month: 'long', year: 'numeric' })

/** Zakładka „Program polecający”: „Polecam jako”, link, saldo prowizji, polecone firmy (poziom 1) i anonimowe poziomy 2–3. */
export default function ReferralProgramPage() {
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [as, setAs] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/referral-program${as ? `?as=${encodeURIComponent(as)}` : ''}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || T.loadError)
      setData(d)
    } catch (e) {
      setError((e as Error).message || T.loadError)
    }
  }, [as])
  useEffect(() => {
    void load()
  }, [load])

  const money = (n: number) => fmtMoney(n, data?.currency || undefined)

  const copy = async () => {
    if (!data) return
    await navigator.clipboard.writeText(data.link).catch(() => undefined)
    setCopied(true)
    toast.success(T.copied)
    setTimeout(() => setCopied(false), 2000)
  }
  const { currentUser } = useAuth()
  const isOfficeUser = currentUser?.role === 'accountant' || currentUser?.role === 'accountant_admin'
  const copyWa = async () => {
    if (!data?.waLink) return
    await navigator.clipboard.writeText(data.waLink).catch(() => undefined)
    toast.success(T.waCopied)
  }

  if (error) return <div className="p-6 text-sm text-destructive">{error}</div>
  if (!data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )

  const showL3 = data.settings.l3Pct > 0 || data.months.some(m => m.l3 > 0)

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="rounded-full bg-emerald-500/15 p-2">
          <Gift className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">{T.title}</h1>
          <p className="text-sm text-muted-foreground">{T.subtitle}</p>
        </div>
      </div>

      {!data.settings.enabled && <p className="rounded-md border p-3 text-sm text-muted-foreground">{T.disabled}</p>}
      {data.blocked && (
        <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{T.codeBlocked}</p>
      )}

      {data.identities.length > 1 && (
        <Card>
          <CardContent className="flex flex-col gap-2 pt-6 sm:flex-row sm:items-center">
            <label className="shrink-0 text-sm font-medium" htmlFor="ref-as">
              {T.asTitle}
            </label>
            <select
              id="ref-as"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm sm:max-w-sm"
              value={data.as}
              onChange={e => setAs(e.target.value)}
            >
              {data.identities.map(i => (
                <option key={i.key} value={i.key}>
                  {i.isCompany ? i.label : `${i.label} ${T.privateSuffix}`}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">{T.asHint}</p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg text-emerald-800 dark:text-emerald-400">{T.linkTitle}</CardTitle>
            <CardDescription>{T.linkHint}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Link polecający mocno na zielono, tak samo widoczny jak „Wyślij znajomemu przez WhatsApp” (21.12.2026) */}
            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 p-3 shadow-lg shadow-emerald-700/25">
              <div className="flex gap-2">
                <Input
                  aria-label="Twój link polecający"
                  readOnly
                  value={data.link}
                  onFocus={e => e.currentTarget.select()}
                  className="h-11 border-0 bg-white text-base font-semibold text-emerald-800 dark:bg-white dark:text-emerald-800"
                />
                <Button
                  onClick={copy}
                  className="h-11 shrink-0 bg-white font-bold text-emerald-800 hover:bg-emerald-50"
                >
                  {copied ? <Check className="mr-1 h-4 w-4" /> : <Copy className="mr-1 h-4 w-4" />}
                  {T.copy}
                </Button>
              </div>
            </div>
            {data.waLink && (
              <div className="space-y-2 rounded-xl border border-emerald-600/40 bg-emerald-500/10 p-3 text-sm">
                <p className="flex items-center gap-1 font-semibold">
                  <MessageCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" /> {T.waTitle}
                </p>
                <p className="text-xs text-muted-foreground">{T.waHint(data.waNumber ?? '')}</p>
                <div className="flex flex-wrap gap-2">
                  {data.waShare && (
                    <Button asChild size="sm" className="bg-emerald-700 hover:bg-emerald-800">
                      <a href={data.waShare} target="_blank" rel="noreferrer">
                        <MessageCircle className="mr-1 h-4 w-4" />
                        {T.waShare}
                      </a>
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={copyWa}>
                    <Copy className="mr-1 h-4 w-4" />
                    {T.waCopy}
                  </Button>
                </div>
              </div>
            )}
            {isOfficeUser && <OfficeReferralInfo link={data.link} />}
            <ReferralQrCodes code={data.code} link={data.link} waLink={data.waLink} />
            <div className="space-y-1 text-sm">
              <p className="font-medium">{T.rulesTitle}</p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>{T.rule1(data.settings.l1Pct)}</li>
                <li>{T.rule2(data.settings.l2Pct, !(data.settings.l3Pct > 0))}</li>
                {data.settings.l3Pct > 0 && <li>{T.rule3level(data.settings.l3Pct)}</li>}
                <li>{T.rule3}</li>
                <li>{T.rule4}</li>
              </ul>
              <a
                href={T.publicPath}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 pt-1 text-sm font-medium text-emerald-700 underline dark:text-emerald-400"
              >
                {T.fullRules} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            {data.partner && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                <p className="flex items-center gap-1 font-medium">
                  <Star className="h-4 w-4 text-amber-700 dark:text-amber-400" /> {T.partnerTitle}
                </p>
                <p className="text-muted-foreground">
                  {T.partnerRule(data.partner.pct, data.partner.months, data.settings.l1Pct)}
                </p>
                {data.partner.since && (
                  <p className="text-xs text-muted-foreground">{T.partnerSince(date(data.partner.since))}</p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.balanceTitle}</CardTitle>
            <CardDescription>{data.isCompany ? T.balanceHintCompany : T.balanceHintPrivate}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.isCompany ? (
              <div className="rounded-md border p-2 text-center">
                <p className="text-xs text-muted-foreground">{T.earned}</p>
                <p className="font-semibold">{money(data.balance.earned)}</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md border p-2">
                  <p className="text-xs text-muted-foreground">{T.earned}</p>
                  <p className="font-semibold">{money(data.balance.earned)}</p>
                </div>
                <div className="rounded-md border p-2">
                  <p className="text-xs text-muted-foreground">{T.used}</p>
                  <p className="font-semibold">{money(data.balance.used)}</p>
                </div>
                <div className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-2">
                  <p className="text-xs text-muted-foreground">{T.balance}</p>
                  <p className="font-semibold text-emerald-700 dark:text-emerald-400">{money(data.balance.balance)}</p>
                </div>
              </div>
            )}
            {data.companyCredit && (
              <div className="space-y-2 border-t pt-3">
                <p className="text-sm font-medium">{T.companyCreditTitle}</p>
                <p className="text-xs text-muted-foreground">{T.companyCreditHint}</p>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md border p-2">
                    <p className="text-xs text-muted-foreground">{T.earned}</p>
                    <p className="font-semibold">{money(data.companyCredit.earned)}</p>
                  </div>
                  <div className="rounded-md border p-2">
                    <p className="text-xs text-muted-foreground">{T.used}</p>
                    <p className="font-semibold">{money(data.companyCredit.used)}</p>
                  </div>
                  <div className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-2">
                    <p className="text-xs text-muted-foreground">{T.balance}</p>
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {money(data.companyCredit.balance)}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{T.level1Title}</CardTitle>
        </CardHeader>
        <CardContent>
          {data.level1.length ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{T.colName}</TableHead>
                    <TableHead>{T.colKind}</TableHead>
                    <TableHead className="w-0">{T.colSince}</TableHead>
                    <TableHead className="w-0">{T.colStatus}</TableHead>
                    <TableHead className="text-right">{T.colLastMonth}</TableHead>
                    <TableHead className="text-right">{T.colAmount}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.level1.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="min-w-[10rem] whitespace-normal break-words font-medium" title={r.name}>
                        {shortCompanyName(r.name)}
                      </TableCell>
                      <TableCell>{kindLabel(r.kind)}</TableCell>
                      <TableCell>
                        {date(r.since)}
                        {r.partnerUntil && data.partner && (
                          <div className="whitespace-nowrap text-xs text-amber-700 dark:text-amber-400">
                            {T.partnerUntil(data.partner.pct, date(r.partnerUntil))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={r.status === 'active' ? 'secondary' : 'destructive'}>
                          {r.status === 'active' ? T.statusActive : T.statusBlocked}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">{money(r.lastMonth)}</TableCell>
                      <TableCell className="text-right font-medium">{money(r.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{T.level1Empty}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{T.level2Title}</CardTitle>
          <CardDescription>{T.level2Hint}</CardDescription>
        </CardHeader>
        <CardContent>
          {data.level2.length + data.level3.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{T.colLevel}</TableHead>
                  <TableHead>{T.colKind}</TableHead>
                  <TableHead className="text-right">{T.colAmount}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...data.level2.map(r => ({ ...r, level: 2 })), ...data.level3.map(r => ({ ...r, level: 3 }))].map(
                  (r, i) => (
                    <TableRow key={i}>
                      <TableCell>{r.level}</TableCell>
                      <TableCell>{kindLabel(r.kind)}</TableCell>
                      <TableCell className="text-right font-medium">{money(r.amount)}</TableCell>
                    </TableRow>
                  ),
                )}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">{T.level2Empty}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{T.historyTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          {data.months.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{T.colMonth}</TableHead>
                  <TableHead className="text-right">{T.colL1}</TableHead>
                  <TableHead className="text-right">{T.colL2}</TableHead>
                  {showL3 && <TableHead className="text-right">{T.colL3}</TableHead>}
                  <TableHead className="text-right">{T.colUsed}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.months.map(m => (
                  <TableRow key={m.month}>
                    <TableCell className="capitalize">{monthLabel(m.month)}</TableCell>
                    <TableCell className="text-right">{money(m.l1)}</TableCell>
                    <TableCell className="text-right">{money(m.l2)}</TableCell>
                    {showL3 && <TableCell className="text-right">{money(m.l3)}</TableCell>}
                    <TableCell className="text-right">{money(m.used)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">{T.historyEmpty}</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
