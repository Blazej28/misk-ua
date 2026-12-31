import { fieldErrorId, fieldId, type InvoiceField } from '@/lib/invoicing/form-errors'

/** Atrybuty pola z błędem: czerwona ramka i powiązanie z opisem dla czytnika ekranu. */
export const fieldProps = (k: InvoiceField, errors: Partial<Record<InvoiceField, string>>) => ({
  id: fieldId(k),
  'aria-invalid': errors[k] ? true : undefined,
  'aria-describedby': errors[k] ? fieldErrorId(k) : undefined,
})

export function FieldError({ k, errors }: { k: InvoiceField; errors: Partial<Record<InvoiceField, string>> }) {
  if (!errors[k]) return null
  return (
    <p id={fieldErrorId(k)} className="text-xs font-medium text-destructive">
      {errors[k]}
    </p>
  )
}
