import type { Invoice, InvoiceStatus } from './types'

// ==================== PDF/XML GENERATION ====================

export const canGeneratePDF = (invoice: Invoice): boolean => {
  return invoice.status === 'issued' || invoice.status === 'sent' || invoice.status === 'paid'
}

export const canGenerateXML = (invoice: Invoice): boolean => {
  return invoice.status === 'issued' || invoice.status === 'sent' || invoice.status === 'paid'
}

export const canDownloadPDF = (invoice: Invoice): boolean => {
  return !!invoice.pdf_url
}

export const canDownloadXML = (invoice: Invoice): boolean => {
  return !!invoice.xml_url
}

// ==================== KSeF INTEGRATION ====================

export type KsefAction = 'prepare' | 'send' | 'check_status' | 'import' | 'mark_error'

export const canPrepareForKsef = (invoice: Invoice): boolean => {
  // Tylko faktury issued mogą być przygotowane do KSeF
  if (invoice.status !== 'issued') return false
  
  // Nie można przygotować jeśli już wysłana
  if (invoice.ksef_status === 'sent' || invoice.ksef_status === 'accepted' || invoice.ksef_status === 'imported') {
    return false
  }
  
  return true
}

export const canSendToKsef = (invoice: Invoice): boolean => {
  return invoice.ksef_status === 'ready_to_send' && invoice.status === 'issued'
}

export const isLockedForEditing = (invoice: Invoice): boolean => {
  // Zablokuj edycję gdy wysłano do KSeF
  return invoice.ksef_status === 'sent' || invoice.ksef_status === 'accepted' || invoice.ksef_status === 'imported'
}

export const canEditInvoice = (invoice: Invoice, fieldName?: string): boolean => {
  // Robocze faktury zawsze można edytować
  if (invoice.status === 'draft') return true
  
  // Po wysłaniu do KSeF - niektóre pola są zablokowane
  if (isLockedForEditing(invoice)) {
    const lockedFields = ['invoice_number', 'issue_date', 'sale_date', 'contractor_id', 'items', 'net_amount', 'vat_amount', 'gross_amount']
    if (fieldName && lockedFields.includes(fieldName)) {
      return false
    }
    // Jeśli nie podano fieldName, wskaż że główne dane są zablokowane
    return !fieldName
  }
  
  return true
}

export const canCreateCorrection = (invoice: Invoice): boolean => {
  // Tylko faktury issued/sent/paid mogą być korygowane
  if (!['issued', 'sent', 'paid'].includes(invoice.status)) {
    return false
  }
  
  // Jeśli już wysłana do KSeF, korekta musi być robiona nową fakturą correction
  if (isLockedForEditing(invoice)) {
    return true // Ale poprzez nową fakturę correction
  }
  
  return true
}

export const canCancelInvoice = (invoice: Invoice): boolean => {
  // Nie można anulować jeśli już opłacona
  if (invoice.status === 'paid' && (invoice.paid_amount || 0) > 0) {
    return false
  }
  
  // Anulowanie wymagane dla robin, issued, sent
  return ['draft', 'issued', 'sent', 'overdue'].includes(invoice.status)
}

// ==================== KSEF STATUS TRANSITIONS ====================

export const getNextKsefStatuses = (current: string | undefined): string[] => {
  switch (current) {
    case undefined:
    case 'not_sent':
      return ['ready_to_send', 'imported']
    case 'ready_to_send':
      return ['sent', 'error', 'not_sent']
    case 'sent':
      return ['accepted', 'rejected', 'error']
    case 'accepted':
    case 'imported':
    case 'rejected':
    case 'error':
      return []
    default:
      return []
  }
}

export const getKsefStatusColor = (status?: string): string => {
  switch (status) {
    case 'not_sent':
      return 'text-gray-600'
    case 'ready_to_send':
      return 'text-amber-600'
    case 'sent':
      return 'text-blue-600'
    case 'accepted':
    case 'imported':
      return 'text-green-600'
    case 'rejected':
    case 'error':
      return 'text-red-600'
    default:
      return 'text-gray-600'
  }
}

// ==================== PDF/XML GENERATION HELPERS ====================

export const generateInvoiceXML = (invoice: Invoice, company: any): string => {
  // MVP: Zwróć placeholder XML z danymi faktury
  // W przyszłości to będzie zgodne z schematem KSeF
  
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<FakturaVAT>
  <Naglowek>
    <NumerFaktury>${invoice.invoice_number}</NumerFaktury>
    <DataWystawienia>${invoice.issue_date}</DataWystawienia>
    <DataSprzedazy>${invoice.sale_date}</DataSprzedazy>
  </Naglowek>
  <Sprzedawca>
    <Nazwa>${company?.name || ''}</Nazwa>
    <NIP>${company?.nip || ''}</NIP>
  </Sprzedawca>
  <Nabywca>
    <Nazwa>${invoice.contractor?.name || ''}</Nazwa>
    <NIP>${invoice.contractor?.nip || ''}</NIP>
  </Nabywca>
  <Pozycje>
${invoice.items.map(item => `    <Pozycja>
      <Nazwa>${item.name}</Nazwa>
      <Ilosc>${item.quantity}</Ilosc>
      <Jednostka>${item.unit}</Jednostka>
      <CenaNetto>${item.net_price}</CenaNetto>
      <StawkaVAT>${item.vat_rate}%</StawkaVAT>
      <WartoscNetto>${item.net_amount}</WartoscNetto>
      <WartoscVAT>${item.vat_amount}</WartoscVAT>
      <WartoscBrutto>${item.gross_amount}</WartoscBrutto>
    </Pozycja>`).join('\n')}
  </Pozycje>
  <Razem>
    <RazemNetto>${invoice.net_amount}</RazemNetto>
    <RazemVAT>${invoice.vat_amount}</RazemVAT>
    <RazemBrutto>${invoice.gross_amount}</RazemBrutto>
  </Razem>
  <Waluta>${invoice.currency}</Waluta>
  <TerminPlatnosci>${invoice.due_date}</TerminPlatnosci>
</FakturaVAT>`
  
  return xml
}

export const generateInvoicePDFContent = (invoice: Invoice, company: any): string => {
  // MVP: Zwróć HTML który może być konwertowany do PDF
  // W przyszłości to będzie bardziej skomplikowany PDF z proper branding
  
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Faktura ${invoice.invoice_number}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { padding: 8px; text-align: left; border: 1px solid #ddd; }
    th { background-color: #f0f0f0; }
    .header { text-align: center; font-size: 24px; font-weight: bold; margin-bottom: 20px; }
    .section-title { font-weight: bold; margin-top: 20px; margin-bottom: 10px; }
    .company-info { display: flex; gap: 40px; margin: 20px 0; }
    .info-block { flex: 1; }
    .totals { margin-top: 20px; }
    .total-row { display: flex; justify-content: flex-end; padding: 5px 0; }
    .total-label { width: 150px; }
    .total-amount { width: 100px; text-align: right; }
  </style>
</head>
<body>
  <div class="header">FAKTURA ${invoice.invoice_number}</div>
  
  <div class="section-title">Dane dokumentu</div>
  <p>Data wystawienia: ${new Date(invoice.issue_date).toLocaleDateString('pl-PL')}</p>
  <p>Data sprzedaży: ${new Date(invoice.sale_date).toLocaleDateString('pl-PL')}</p>
  <p>Termin płatności: ${new Date(invoice.due_date).toLocaleDateString('pl-PL')}</p>
  
  <div class="company-info">
    <div class="info-block">
      <div class="section-title">Sprzedawca</div>
      <p>${company?.name}</p>
      <p>NIP: ${company?.nip}</p>
      <p>${company?.address}</p>
      <p>${company?.postal_code} ${company?.city}</p>
    </div>
    <div class="info-block">
      <div class="section-title">Nabywca</div>
      <p>${invoice.contractor?.name}</p>
      <p>NIP: ${invoice.contractor?.nip}</p>
      <p>${invoice.contractor?.address}</p>
      <p>${invoice.contractor?.postal_code} ${invoice.contractor?.city}</p>
    </div>
  </div>
  
  <div class="section-title">Pozycje faktury</div>
  <table>
    <thead>
      <tr>
        <th>Nazwa</th>
        <th>Ilość</th>
        <th>Jednostka</th>
        <th>Cena netto</th>
        <th>VAT %</th>
        <th>Netto</th>
        <th>VAT</th>
        <th>Brutto</th>
      </tr>
    </thead>
    <tbody>
${invoice.items.map(item => `      <tr>
        <td>${item.name}</td>
        <td>${item.quantity}</td>
        <td>${item.unit}</td>
        <td>${item.net_price.toFixed(2)}</td>
        <td>${item.vat_rate}%</td>
        <td>${item.net_amount.toFixed(2)}</td>
        <td>${item.vat_amount.toFixed(2)}</td>
        <td>${item.gross_amount.toFixed(2)}</td>
      </tr>`).join('\n')}
    </tbody>
  </table>
  
  <div class="totals">
    <div class="total-row">
      <span class="total-label">Razem netto:</span>
      <span class="total-amount">${invoice.net_amount.toFixed(2)}</span>
    </div>
    <div class="total-row">
      <span class="total-label">VAT razem:</span>
      <span class="total-amount">${invoice.vat_amount.toFixed(2)}</span>
    </div>
    <div class="total-row" style="font-weight: bold; font-size: 16px;">
      <span class="total-label">Razem brutto:</span>
      <span class="total-amount">${invoice.gross_amount.toFixed(2)} ${invoice.currency}</span>
    </div>
  </div>
</body>
</html>`
  
  return html
}
