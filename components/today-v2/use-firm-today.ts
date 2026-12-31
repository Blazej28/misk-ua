'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MoneySummary } from '@/lib/bank/money-summary'
import type { CashGap } from '@/lib/client/cash-gap'
import { summarizeReceivables, type ReceivableRow, type ReceivablesSummary } from '@/lib/client/receivables'
import type { Checked } from '@/lib/client/today'

type PurchasesDue = {
  overdueCount: number
  overdueTotal: number
  invoices: { number: string | null; seller: string | null; due_date: string | null; overdue: boolean }[]
}
type Asked = { description?: string | null; invoice_number?: string | null; seller_name?: string | null }

/** Wszystkie źródła ekranu „Dziś” firmy; null = nie udało się wczytać, undefined = osoba nie ma do tego dostępu. */
export type FirmTodaySources = {
  missing: Checked<Asked[]>
  questions: Checked<Asked[]>
  statements: Checked
  purchases: Checked<PurchasesDue>
  receivables: Checked<ReceivablesSummary>
  money: Checked<MoneySummary>
  cashGap: Checked<CashGap>
}

type Json = Record<string, unknown>

/** 403 = nie dotyczy tej osoby, każdy inny błąd albo zła odpowiedź = nie wiadomo. */
async function read<T>(url: string, pick: (j: Json) => T | null | undefined): Promise<Checked<T>> {
  try {
    const r = await fetch(url, { cache: 'no-store' })
    if (r.status === 403) return undefined
    return r.ok ? pick(await r.json()) : null
  } catch {
    return null
  }
}
const list = (v: unknown) => (Array.isArray(v) ? (v as Asked[]) : null)

/**
 * Dane ekranu „Dziś” jednej firmy, wczytane raz. Komponent ma key = id firmy, a spóźniona odpowiedź przepada,
 * więc po przełączeniu firmy nie widać liczb poprzedniej.
 */
export function useFirmToday(companyId: string, view: { invoices: boolean; documents: boolean; bank: boolean }) {
  const [sources, setSources] = useState<FirmTodaySources | null>(null)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const latest = useRef(0)
  const { invoices, documents, bank } = view

  const load = useCallback(async () => {
    const seq = ++latest.current
    setSources(null)
    const id = encodeURIComponent(companyId)
    const today = new Date().toLocaleDateString('sv-SE')
    const [missing, questions, statements, purchases, receivables, money, cashGap] = await Promise.all([
      read(`/api/braki?company_id=${id}`, j => list(j.items)),
      read(`/api/ksef/client-questions?company_id=${id}`, j => list(j.items)),
      bank
        ? read(`/api/invoicing/bank/statements?company_id=${id}`, j =>
            typeof j.missing === 'number' ? j.missing : null,
          )
        : undefined,
      documents
        ? read(`/api/client/purchases-due?company_id=${id}`, j =>
            typeof j.overdueCount === 'number' ? (j as unknown as PurchasesDue) : null,
          )
        : undefined,
      invoices
        ? read(`/api/invoicing/invoices?company_id=${id}&payment=unpaid&include_ksef=1`, j =>
            Array.isArray(j.invoices) ? summarizeReceivables(j.invoices as ReceivableRow[], today) : null,
          )
        : undefined,
      bank
        ? read(`/api/client/money?company_id=${id}`, j =>
            j.hidden ? undefined : Array.isArray(j.accounts) ? (j as unknown as MoneySummary) : null,
          )
        : undefined,
      bank
        ? read(`/api/client/cash-gap?company_id=${id}`, j =>
            j.hidden ? undefined : j.state ? (j as unknown as CashGap) : null,
          )
        : undefined,
    ])
    if (seq !== latest.current) return
    setSources({ missing, questions, statements, purchases, receivables, money, cashGap })
    setCheckedAt(new Date())
  }, [companyId, invoices, documents, bank])

  useEffect(() => {
    void load()
    return () => {
      latest.current++
    }
  }, [load])

  return { sources, checkedAt, load }
}
