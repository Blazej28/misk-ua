// Export utilities for invoices

export interface InvoiceExportRow {
  'Numer faktury': string
  'Numer KSeF': string
  'Kontrahent': string
  'NIP': string
  'Data wystawienia': string
  'Data sprzedaży': string
  'Termin płatności': string
  'Netto (PLN)': string
  'VAT (PLN)': string
  'Brutto (PLN)': string
  'Status płatności': string
  'Status KSeF': string
  'Typ dokumentu': string
  'Źródło': string
}

export const exportToCSV = (invoices: any[], filename = 'faktury.csv') => {
  const rows: InvoiceExportRow[] = invoices.map(inv => ({
    'Numer faktury': inv.invoice_number || '',
    'Numer KSeF': inv.ksef_number || '',
    'Kontrahent': inv.contractor_name || '',
    'NIP': inv.contractor_nip || '',
    'Data wystawienia': inv.issue_date || '',
    'Data sprzedaży': inv.sale_date || '',
    'Termin płatności': inv.due_date || '',
    'Netto (PLN)': (inv.net_amount || 0).toFixed(2),
    'VAT (PLN)': (inv.vat_amount || 0).toFixed(2),
    'Brutto (PLN)': (inv.gross_amount || 0).toFixed(2),
    'Status płatności': formatPaymentStatus(inv.payment_status),
    'Status KSeF': formatKsefStatus(inv.ksef_status),
    'Typ dokumentu': formatInvoiceType(inv.invoice_type),
    'Źródło': formatSource(inv.source),
  }))
  
  const headers = Object.keys(rows[0] || {})
  const csv = [
    headers.join(','),
    ...rows.map(row => 
      headers.map(header => {
        const value = row[header as keyof InvoiceExportRow]
        // Escape commas and quotes in CSV
        return typeof value === 'string' && (value.includes(',') || value.includes('"'))
          ? `"${value.replace(/"/g, '""')}"`
          : value
      }).join(',')
    )
  ].join('\n')
  
  downloadFile(csv, filename, 'text/csv;charset=utf-8;')
}

export const exportToExcel = (invoices: any[], filename = 'faktury.xlsx') => {
  // For Excel, we'll create a simple HTML table that can be opened in Excel
  const rows = invoices.map(inv => ({
    'Numer faktury': inv.invoice_number || '',
    'Numer KSeF': inv.ksef_number || '',
    'Kontrahent': inv.contractor_name || '',
    'NIP': inv.contractor_nip || '',
    'Data wystawienia': inv.issue_date || '',
    'Data sprzedaży': inv.sale_date || '',
    'Termin płatności': inv.due_date || '',
    'Netto (PLN)': (inv.net_amount || 0).toFixed(2),
    'VAT (PLN)': (inv.vat_amount || 0).toFixed(2),
    'Brutto (PLN)': (inv.gross_amount || 0).toFixed(2),
    'Status płatności': formatPaymentStatus(inv.payment_status),
    'Status KSeF': formatKsefStatus(inv.ksef_status),
    'Typ dokumentu': formatInvoiceType(inv.invoice_type),
    'Źródło': formatSource(inv.source),
  }))
  
  const headers = Object.keys(rows[0] || {})
  const html = `
    <table>
      <thead>
        <tr>${headers.map(h => `<td><b>${h}</b></td>`).join('')}</tr>
      </thead>
      <tbody>
        ${rows.map(row => 
          `<tr>${headers.map(h => `<td>${row[h as keyof typeof row]}</td>`).join('')}</tr>`
        ).join('')}
      </tbody>
    </table>
  `
  
  downloadFile(html, filename, 'application/vnd.ms-excel;charset=utf-8;')
}

const downloadFile = (content: string, filename: string, type: string) => {
  const BOM = '\uFEFF'
  const blob = new Blob([BOM + content], { type })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  link.style.visibility = 'hidden'
  
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

const formatPaymentStatus = (status: string): string => {
  const map: Record<string, string> = {
    paid: 'Opłacona',
    unpaid: 'Nieopłacona',
    partially_paid: 'Częściowo opłacona',
    overdue: 'Po terminie',
    cancelled: 'Anulowana',
  }
  return map[status] || status
}

const formatKsefStatus = (status: string): string => {
  const map: Record<string, string> = {
    draft: 'Robocza',
    to_send: 'Do wysłania',
    sending: 'Wysyłanie',
    sent: 'Wysłane',
    error: 'Błąd',
    ksef_received: 'Numer KSeF nadany',
  }
  return map[status] || status
}

const formatInvoiceType = (type: string): string => {
  const map: Record<string, string> = {
    vat: 'Faktura VAT',
    cost: 'Faktura kosztowa',
    correction: 'Korekta',
    advance: 'Zaliczkowa',
    final: 'Końcowa',
  }
  return map[type] || type
}

const formatSource = (source: string): string => {
  const map: Record<string, string> = {
    manual: 'Ręczna',
    ksef: 'KSeF',
    ai: 'OCR/AI',
    whatsapp: 'WhatsApp',
    import: 'Import',
  }
  return map[source] || source
}
