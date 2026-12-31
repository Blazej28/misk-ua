import { generateTextTracked } from '@/lib/ai/tracked'
import { PAYROLL_PDF_PROMPT, parsePayrollLines, type AccountantPayroll } from './accountant-payroll'
import { AI_MODELS } from '@/lib/ai/models'

const MODEL = process.env.PAYROLL_PDF_MODEL || process.env.TAX_PDF_MODEL || process.env.BANK_PDF_MODEL || AI_MODELS.fast

/** Odczytuje listę płac / listę rachunków / rachunek z PDF przez model AI (Vercel AI Gateway). */
export async function readAccountantPayrollPdf(buf: Uint8Array): Promise<AccountantPayroll> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  try {
    const { text } = await generateTextTracked(
      { source: 'hr_payroll_pdf' },
      {
        model: MODEL,
        abortSignal: controller.signal,
        maxOutputTokens: 8_000,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'file', data: buf, mediaType: 'application/pdf' },
              { type: 'text', text: PAYROLL_PDF_PROMPT },
            ],
          },
        ],
      },
    )
    return parsePayrollLines(text)
  } finally {
    clearTimeout(timer)
  }
}
