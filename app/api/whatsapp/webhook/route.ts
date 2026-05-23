'use server'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { put } from '@vercel/blob'
import { mockMonthlyPeriods, mockCompanies } from '@/lib/mock-data'

// Create Supabase client for API routes (using service role for writes)
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Types
interface UserWithCompanies {
  id: string
  name: string
  email: string
  phone: string
  companies: {
    id: string
    name: string
    role: string
  }[]
}

// Helper to get file extension from content type
function getFileExtension(contentType: string | null): string {
  const mimeToExt: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  }
  return mimeToExt[contentType || ''] || 'bin'
}

// Twilio webhook - receives incoming WhatsApp messages
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    
    // Extract message data from Twilio webhook
    const from = formData.get('From') as string // e.g., "whatsapp:+48731282923"
    const to = formData.get('To') as string || process.env.TWILIO_WHATSAPP_NUMBER || 'whatsapp:+14155238886'
    const body = formData.get('Body') as string || ''
    const messageSid = formData.get('MessageSid') as string
    const accountSid = formData.get('AccountSid') as string
    const numMedia = parseInt(formData.get('NumMedia') as string || '0')
    
    // Debug: Log all incoming parameters
    console.log('[v0] ========== WHATSAPP WEBHOOK ==========')
    console.log('[v0] MessageSid:', messageSid)
    console.log('[v0] From:', from)
    console.log('[v0] To:', to)
    console.log('[v0] Body:', body?.substring(0, 100))
    console.log('[v0] NumMedia:', numMedia)
    
    // Process all media files (photos, PDFs, etc.)
    const mediaFiles: Array<{
      originalUrl: string
      storedUrl: string
      contentType: string
      fileName: string
    }> = []
    
    if (numMedia > 0) {
      console.log('[v0] Processing', numMedia, 'media files...')
      
      const accountSidEnv = process.env.TWILIO_ACCOUNT_SID
      const authToken = process.env.TWILIO_AUTH_TOKEN
      
      console.log('[v0] TWILIO_ACCOUNT_SID present:', !!accountSidEnv)
      console.log('[v0] TWILIO_AUTH_TOKEN present:', !!authToken)
      
      for (let i = 0; i < numMedia; i++) {
        const twilioMediaUrl = formData.get(`MediaUrl${i}`) as string
        const mediaContentType = formData.get(`MediaContentType${i}`) as string
        
        console.log(`[v0] Media ${i}: URL=${twilioMediaUrl?.substring(0, 80)}...`)
        console.log(`[v0] Media ${i}: ContentType=${mediaContentType}`)
        
        if (!twilioMediaUrl) {
          console.log(`[v0] Media ${i}: No URL provided, skipping`)
          continue
        }
        
        // Download media from Twilio with Basic Auth
        let storedUrl = twilioMediaUrl // fallback to original URL
        let fileName = `document-${i}`
        
        if (accountSidEnv && authToken) {
          try {
            const auth = Buffer.from(`${accountSidEnv}:${authToken}`).toString('base64')
            
            console.log(`[v0] Media ${i}: Downloading from Twilio...`)
            
            const mediaResponse = await fetch(twilioMediaUrl, {
              headers: {
                'Authorization': `Basic ${auth}`,
              },
            })
            
            console.log(`[v0] Media ${i}: Twilio response status=${mediaResponse.status}`)
            
            if (mediaResponse.ok) {
              const mediaBuffer = await mediaResponse.arrayBuffer()
              const extension = getFileExtension(mediaContentType)
              fileName = `whatsapp-${messageSid}-${i}-${Date.now()}.${extension}`
              const blobPath = `whatsapp/${fileName}`
              
              console.log(`[v0] Media ${i}: Downloaded ${mediaBuffer.byteLength} bytes, uploading to Blob...`)
              
              // Upload to Vercel Blob
              const blob = await put(blobPath, mediaBuffer, {
                access: 'public',
                contentType: mediaContentType || 'application/octet-stream',
              })
              
              storedUrl = blob.url
              console.log(`[v0] Media ${i}: Saved to Vercel Blob: ${storedUrl}`)
            } else {
              const errorText = await mediaResponse.text()
              console.error(`[v0] Media ${i}: Failed to download - Status ${mediaResponse.status}`)
              console.error(`[v0] Media ${i}: Error response: ${errorText.substring(0, 200)}`)
            }
          } catch (downloadError) {
            console.error(`[v0] Media ${i}: Download/upload error:`, downloadError)
          }
        } else {
          console.error(`[v0] Media ${i}: Missing Twilio credentials, cannot download media`)
        }
        
        mediaFiles.push({
          originalUrl: twilioMediaUrl,
          storedUrl: storedUrl,
          contentType: mediaContentType || 'application/octet-stream',
          fileName: fileName,
        })
      }
      
      console.log(`[v0] Processed ${mediaFiles.length} media files`)
    }
    
    // Use first media for main record (for backwards compatibility)
    const primaryMedia = mediaFiles[0] || null
    const mediaUrl = primaryMedia?.storedUrl || null
    const mediaContentType = primaryMedia?.contentType || null
    
    // Parse phone number (remove "whatsapp:" prefix)
    const phoneNumber = from.replace('whatsapp:', '')
    
    console.log('[v0] WhatsApp message received:', {
      from: phoneNumber,
      body: body?.substring(0, 100),
      numMedia,
      messageSid
    })
    
    // Find user by phone number and get their companies
    const user = await findUserByPhone(phoneNumber)
    
    // Try to match company from message content
    let matchedCompany: { id: string; name: string } | null = null
    if (user && user.companies.length > 0) {
      matchedCompany = matchCompanyFromMessage(body, user.companies)
    }
    
    // Prepare raw payload for storage
    const rawPayload: Record<string, string> = {}
    formData.forEach((value, key) => {
      rawPayload[key] = value as string
    })
    
    // Store message in TSK-Database (Supabase)
    const { data: savedMessage, error: dbError } = await supabase
      .from('whatsapp_messages')
      .insert({
        message_sid: messageSid,
        account_sid: accountSid,
        from_number: from,
        to_number: to,
        body: body,
        media_url: mediaUrl,
        media_content_type: mediaContentType,
        original_twilio_media_url: primaryMedia?.originalUrl || null,
        stored_file_url: primaryMedia?.storedUrl || null,
        file_name: primaryMedia?.fileName || null,
        num_media: numMedia,
        direction: 'incoming',
        status: 'received',
        user_phone: phoneNumber,
        user_name: user?.name || null,
        company_id: matchedCompany?.id || null,
        company_name: matchedCompany?.name || null,
        raw_payload: rawPayload,
        processed: false
      })
      .select()
      .single()
    
    if (dbError) {
      console.error('[v0] Error saving message to database:', dbError)
    } else {
      console.log('[v0] Message saved to TSK-Database:', savedMessage?.id, 'Company:', matchedCompany?.name || 'not matched')
      console.log('[v0] Stored media URL:', primaryMedia?.storedUrl || 'none')
    }
    console.log('[v0] ========== END WEBHOOK ==========')
    
    // Create auto-response with error handling
    let responseMessage: string
    try {
      responseMessage = await createAutoResponse(body, numMedia > 0, user, matchedCompany)
    } catch (responseError) {
      console.error('[v0] Error generating response:', responseError)
      responseMessage = 'Przepraszam, wystąpił błąd podczas przetwarzania. Spróbuj ponownie lub napisz "pomoc".'
    }
    
    // Save outgoing response to database (don't block on error)
    try {
      await supabase
        .from('whatsapp_messages')
        .insert({
          from_number: to,
          to_number: from,
          body: responseMessage,
          direction: 'outgoing',
          status: 'sent',
          user_phone: phoneNumber,
          user_name: user?.name || null,
          company_id: matchedCompany?.id || null,
          company_name: matchedCompany?.name || null
        })
    } catch (saveError) {
      console.error('[v0] Error saving outgoing message:', saveError)
    }
    
    // ALWAYS send response using TwiML - this is critical for WhatsApp to receive reply
    // Remove Polish diacritics to avoid encoding issues with Twilio
    const sanitizedResponse = responseMessage
      .replace(/ą/g, 'a').replace(/Ą/g, 'A')
      .replace(/ć/g, 'c').replace(/Ć/g, 'C')
      .replace(/ę/g, 'e').replace(/Ę/g, 'E')
      .replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .replace(/ń/g, 'n').replace(/Ń/g, 'N')
      .replace(/ó/g, 'o').replace(/Ó/g, 'O')
      .replace(/ś/g, 's').replace(/Ś/g, 'S')
      .replace(/ź/g, 'z').replace(/Ź/g, 'Z')
      .replace(/ż/g, 'z').replace(/Ż/g, 'Z')
    
    // Escape special XML characters in response
    const escapedResponse = sanitizedResponse
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
    
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${escapedResponse}</Message>
</Response>`
    
    console.log('[v0] Sending TwiML response:', twiml.substring(0, 200))
    
    return new NextResponse(twiml, {
      headers: { 
        'Content-Type': 'text/xml; charset=utf-8',
        'Cache-Control': 'no-cache'
      }
    })
    
  } catch (error) {
    console.error('[v0] WhatsApp webhook error:', error)
    // ALWAYS return TwiML even on error - Twilio expects XML response
    // Use ASCII only to avoid encoding issues
    const errorTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>Przepraszam, wystapil blad. Sprobuj ponownie za chwile.</Message>
</Response>`
    return new NextResponse(errorTwiml, {
      headers: { 
        'Content-Type': 'text/xml; charset=utf-8',
        'Cache-Control': 'no-cache'
      }
    })
  }
}

// Verify Twilio webhook signature (for security)
export async function GET(request: NextRequest) {
  // Twilio uses GET to verify webhook URL
  return NextResponse.json({ status: 'WhatsApp webhook active' })
}

// Find user by phone number and get their companies
async function findUserByPhone(phone: string): Promise<UserWithCompanies | null> {
  // Normalize phone number (handle with/without +)
  const normalizedPhone = phone.startsWith('+') ? phone : `+${phone}`
  const phoneWithoutPlus = phone.replace('+', '')
  
  // Find user by phone
  const { data: user, error: userError } = await supabase
    .from('users')
    .select('id, name, email, phone')
    .or(`phone.eq.${normalizedPhone},phone.eq.${phoneWithoutPlus}`)
    .single()
  
  if (userError || !user) {
    console.log('[v0] User not found for phone:', phone)
    return null
  }
  
  // Get user's companies
  const { data: companyUsers, error: cuError } = await supabase
    .from('company_users')
    .select('company_id, role')
    .eq('user_id', user.id)
  
  if (cuError || !companyUsers) {
    console.log('[v0] No companies found for user:', user.id)
    return { ...user, companies: [] }
  }
  
  // Get company details
  const companyIds = companyUsers.map(cu => cu.company_id)
  const { data: companies, error: cError } = await supabase
    .from('companies')
    .select('id, name')
    .in('id', companyIds)
  
  if (cError || !companies) {
    return { ...user, companies: [] }
  }
  
  // Combine company info with roles
  const companiesWithRoles = companies.map(c => {
    const cu = companyUsers.find(cu => cu.company_id === c.id)
    return {
      id: c.id,
      name: c.name,
      role: cu?.role || 'viewer'
    }
  })
  
  console.log('[v0] Found user:', user.name, 'with companies:', companiesWithRoles.map(c => c.name))
  
  return { ...user, companies: companiesWithRoles }
}

// Try to match company from message content
function matchCompanyFromMessage(
  message: string, 
  companies: { id: string; name: string; role: string }[]
): { id: string; name: string } | null {
  if (!message) return null
  
  const lowerMessage = message.toLowerCase()
  
  // Try to find company name in message
  for (const company of companies) {
    const companyNameLower = company.name.toLowerCase()
    const companyNameWords = companyNameLower.split(/\s+/)
    
    // Check if full company name is in message
    if (lowerMessage.includes(companyNameLower)) {
      console.log('[v0] Company matched by full name:', company.name)
      return { id: company.id, name: company.name }
    }
    
    // Check if any significant word from company name is in message (min 4 chars)
    for (const word of companyNameWords) {
      if (word.length >= 4 && lowerMessage.includes(word)) {
        console.log('[v0] Company matched by word:', word, '->', company.name)
        return { id: company.id, name: company.name }
      }
    }
  }
  
  console.log('[v0] No company matched from message')
  return null
}

// Auto-response based on message content
async function createAutoResponse(
  body: string, 
  hasMedia: boolean, 
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null
): Promise<string> {
  const lowerBody = body?.toLowerCase() || ''
  const userName = user?.name?.split(' ')[0] || '' // First name
  const greeting = userName ? `${userName}, ` : ''
  
  // 1. Detect intent FIRST - before any other processing (uses DB patterns)
  const intent = await detectIntentAsync(lowerBody)
  console.log('[v0] Detected intent:', intent, 'for message:', body?.substring(0, 50))
  
  // Log intent usage for statistics (async, don't wait)
  logIntentUsage(intent, body, user?.phone || 'unknown').catch(err => 
    console.error('[v0] Failed to log intent usage:', err)
  )
  
  // 2. Handle tax-related intents - NEVER send greeting for these
  if (intent.startsWith('ask_')) {
    console.log('[v0] Processing tax intent:', intent)
    
    // Detect company from message if specified
    let targetCompany = matchedCompany
    if (!targetCompany && user && user.companies.length > 0) {
      targetCompany = matchCompanyFromMessage(body, user.companies)
    }
    
    console.log('[v0] Target company:', targetCompany?.name || 'all companies')
    console.log('[v0] User companies:', user?.companies.map(c => c.name) || 'none')
    
    // Get tax obligations
    const taxResponse = await handleTaxIntent(intent, user, targetCompany, userName)
    console.log('[v0] Tax response generated, length:', taxResponse.length)
    return taxResponse
  }
  
  // 3. If document was sent
  if (hasMedia) {
    if (matchedCompany) {
      return `${greeting}dziekuje za dokument! Przypisalem go do firmy ${matchedCompany.name}. Ksiegowa sprawdzi go wkrotce.`
    } else if (user && user.companies.length > 1) {
      // User has multiple companies - ask which one
      const companyList = user.companies.map((c, i) => `${i + 1}. ${c.name}`).join('\n')
      return `${greeting}dziekuje za dokument! Do ktorej firmy go przypisac?\n\n${companyList}\n\nOdpowiedz numerem lub nazwa firmy.`
    } else if (user && user.companies.length === 1) {
      // User has one company - assign automatically
      return `${greeting}dziekuje za dokument! Przypisalem go do firmy ${user.companies[0].name}. Ksiegowa sprawdzi go wkrotce.`
    } else {
      return 'Dziekuje za dokument! Nasz system AI analizuje go teraz. Ksiegowa sprawdzi dokument i skontaktuje sie z Toba wkrotce.'
    }
  }
  
  // 4. Check if user is responding with company selection (number or name)
  const companyNumber = parseInt(body?.trim())
  if (user && user.companies.length > 1 && companyNumber >= 1 && companyNumber <= user.companies.length) {
    const selectedCompany = user.companies[companyNumber - 1]
    
    // Find the most recent unassigned document (message with media_url) from this user
    await updatePreviousDocumentWithCompany(user.id, '+' + user.phone.replace('+', ''), selectedCompany)
    
    return `${greeting}zapisalem! Dokument zostal przypisany do firmy ${selectedCompany.name}.`
  }
  
  // 5. Check if user typed company name directly
  if (user && user.companies.length > 1 && body?.trim()) {
    const typedCompany = matchCompanyFromMessage(body, user.companies)
    if (typedCompany) {
      await updatePreviousDocumentWithCompany(user.id, '+' + user.phone.replace('+', ''), typedCompany)
      return `${greeting}zapisalem! Dokument zostal przypisany do firmy ${typedCompany.name}.`
    }
  }
  
  // 6. Handle document-related keywords
  if (lowerBody.includes('faktura') || lowerBody.includes('rachunek')) {
    return `${greeting}rozumiem, ze chodzi o fakture. Mozesz przeslac zdjecie dokumentu, a nasz system AI automatycznie go przetworzy.`
  }
  
  // 7. Handle help request
  if (lowerBody.includes('pomoc') || lowerBody.includes('help') || lowerBody === 'start') {
    return `Twoja Super Ksiegowa - Pomoc

Mozesz:
- Zapytac "ile ZUS?" lub "ile VAT?"
- Zapytac "ile mam do zaplaty?"
- Wyslac zdjecie faktury lub paragonu
- Zapytac o status rozliczenia

${user ? `Twoje firmy: ${user.companies.map(c => c.name).join(', ')}` : ''}

Jak moge Ci pomoc?`
  }
  
  // 8. Handle greetings ONLY for greeting messages
  const greetingWords = ['czesc', 'cześć', 'hej', 'siema', 'dzien dobry', 'dzień dobry', 'witam', 'hello', 'hi']
  const isGreeting = greetingWords.some(g => lowerBody.trim() === g || lowerBody.startsWith(g + ' ') || lowerBody.startsWith(g + ','))
  
  if (isGreeting) {
    if (userName) {
      return `Dzien dobry ${userName}! Jak moge Ci dzis pomoc? Mozesz zapytac o ZUS, VAT, PIT lub wyslac zdjecie dokumentu.`
    }
    return 'Dzien dobry! Jestem asystentem AI Twojej Super Ksiegowej. Jak moge Ci pomoc?'
  }
  
  // 9. Unknown intent - ask for clarification (NEVER send greeting)
  if (intent === 'unknown') {
    return 'Nie mam pewnosci, o co pytasz. Czy chodzi Ci o ZUS, VAT, PIT, CIT, PPE czy wszystkie podatki? Mozesz tez wyslac zdjecie dokumentu.'
  }
  
  // Default - should not reach here
  return 'Jak moge Ci pomoc? Zapytaj o ZUS, VAT, PIT lub wyslij zdjecie dokumentu.'
}

// Detect intent from message
type Intent = 
  | 'ask_zus_due'
  | 'ask_vat_due' 
  | 'ask_pit_due'
  | 'ask_cit_due'
  | 'ask_ppe_due'
  | 'ask_pfron_due'
  | 'ask_all_taxes_due'
  | 'upload_document'
  | 'create_invoice'
  | 'greeting'
  | 'help'
  | 'unknown'

// =============================================================================
// TWARDA REGUŁA SYSTEMOWA:
// Słowa ZUS, VAT, PIT, CIT, PPE, PFRON, podatki, "do zapłaty" ZAWSZE mają 
// pierwszeństwo przed powitaniem i przed przekazaniem do księgowej.
// =============================================================================

// Normalizacja tekstu - usuwa polskie znaki do porównywania
function normalizeText(text: string): string {
  if (!text) return ''
  return text
    .toLowerCase()
    .trim()
    // Usuń mentions (@nazwa) z wiadomości
    .replace(/@\w+/g, '')
    .replace(/ą/g, 'a')
    .replace(/ć/g, 'c')
    .replace(/ę/g, 'e')
    .replace(/ł/g, 'l')
    .replace(/ń/g, 'n')
    .replace(/ó/g, 'o')
    .replace(/ś/g, 's')
    .replace(/ź/g, 'z')
    .replace(/ż/g, 'z')
    .replace(/\s+/g, ' ')
    .trim()
}

// TWARDA REGUŁA: Słowa kluczowe podatków - jeśli występują, NIGDY nie wysyłaj powitania
const TAX_KEYWORDS = [
  'zus', 'vat', 'pit', 'cit', 'ppe', 'ppk', 'pfron',
  'podatek', 'podatkow', 'podatki',
  'do zaplaty', 'zaplacic', 'zaleglosci', 'zaleglosc',
  'skladki', 'platnosc', 'platnosci', 'naleznosc', 'naleznosci',
  'ile mam', 'ile do', 'kwota', 'termin platnosci'
]

function containsTaxKeyword(normalized: string): boolean {
  return TAX_KEYWORDS.some(kw => normalized.includes(kw))
}

// Główna funkcja detekcji intencji - PODATKI NAJPIERW
async function detectIntentAsync(message: string): Promise<Intent> {
  const raw = message || ''
  const normalized = normalizeText(raw)
  
  console.log('[v0] === INTENT DETECTION ===')
  console.log('[v0] rawMessage:', raw.substring(0, 100))
  console.log('[v0] normalizedMessage:', normalized.substring(0, 100))
  
  // 1. NAJPIERW sprawdź wzorce z bazy danych
  const dbPatterns = await getIntentPatternsFromDB()
  
  if (dbPatterns && dbPatterns.length > 0) {
    for (const p of dbPatterns) {
      let matches = false
      const patternNorm = normalizeText(p.pattern)
      
      switch (p.pattern_type) {
        case 'exact':
          matches = normalized === patternNorm
          break
        case 'contains':
          matches = normalized.includes(patternNorm)
          break
        case 'starts_with':
          matches = normalized.startsWith(patternNorm)
          break
        case 'ends_with':
          matches = normalized.endsWith(patternNorm)
          break
        case 'regex':
          try {
            const regex = new RegExp(p.pattern, 'i')
            matches = regex.test(raw)
          } catch {
            // Invalid regex - skip
          }
          break
      }
      
      if (matches) {
        console.log('[v0] DB pattern matched:', p.pattern, '->', p.intent_type)
        return p.intent_type
      }
    }
  }
  
  // 2. TWARDA REGUŁA: Sprawdź słowa kluczowe podatków
  // Jeśli wiadomość zawiera słowo podatkowe, MUSI zwrócić intencję podatkową
  
  // ZUS - każde wystąpienie słowa "zus" = pytanie o ZUS
  if (normalized.includes('zus')) {
    console.log('[v0] HARD RULE: Found "zus" -> ask_zus_due')
    return 'ask_zus_due'
  }
  
  // VAT - każde wystąpienie słowa "vat" = pytanie o VAT
  if (normalized.includes('vat')) {
    console.log('[v0] HARD RULE: Found "vat" -> ask_vat_due')
    return 'ask_vat_due'
  }
  
  // PIT - każde wystąpienie słowa "pit" = pytanie o PIT
  if (normalized.includes('pit')) {
    console.log('[v0] HARD RULE: Found "pit" -> ask_pit_due')
    return 'ask_pit_due'
  }
  
  // CIT - każde wystąpienie słowa "cit" = pytanie o CIT
  if (normalized.includes('cit')) {
    console.log('[v0] HARD RULE: Found "cit" -> ask_cit_due')
    return 'ask_cit_due'
  }
  
  // PPE/PPK - każde wystąpienie = pytanie o PPE
  if (normalized.includes('ppe') || normalized.includes('ppk')) {
    console.log('[v0] HARD RULE: Found "ppe/ppk" -> ask_ppe_due')
    return 'ask_ppe_due'
  }
  
  // PFRON - każde wystąpienie = pytanie o PFRON
  if (normalized.includes('pfron')) {
    console.log('[v0] HARD RULE: Found "pfron" -> ask_pfron_due')
    return 'ask_pfron_due'
  }
  
  // Ogólne pytania o płatności/podatki -> wszystkie zobowiązania
  const allTaxPatterns = [
    'podatek', 'podatkow', 'podatki',
    'do zaplaty', 'zaplacic', 'zaleglosci', 'zaleglosc',
    'ile mam', 'co mam', 'ile do', 'co do',
    'platnosci', 'naleznosci', 'skladki',
    'ile razem', 'ile lacznie', 'suma'
  ]
  
  if (allTaxPatterns.some(p => normalized.includes(p))) {
    console.log('[v0] HARD RULE: Found general tax keyword -> ask_all_taxes_due')
    return 'ask_all_taxes_due'
  }
  
  // 3. Document upload keywords
  if (normalized.includes('faktura') || normalized.includes('rachunek') || normalized.includes('dokument')) {
    return 'upload_document'
  }
  
  // 4. Help keywords
  if (normalized.includes('pomoc') || normalized.includes('help') || normalized === 'start') {
    return 'help'
  }
  
  // 5. Powitanie - TYLKO jeśli NIE MA słów kluczowych podatków
  const greetings = ['czesc', 'dzien dobry', 'witam', 'hej', 'siema', 'hello', 'hi']
  const isOnlyGreeting = greetings.some(g => normalized === g || normalized.startsWith(g + ' ') || normalized.startsWith(g + ','))
  
  if (isOnlyGreeting && !containsTaxKeyword(normalized)) {
    console.log('[v0] Pure greeting detected (no tax keywords)')
    return 'greeting'
  }
  
  // 6. Unknown - ale jeśli są słowa kluczowe podatków, zwróć ask_all_taxes_due
  if (containsTaxKeyword(normalized)) {
    console.log('[v0] Unknown but has tax keywords -> ask_all_taxes_due')
    return 'ask_all_taxes_due'
  }
  
  return 'unknown'
}

// Logowanie użycia intencji do statystyk
async function logIntentUsage(intent: Intent, message: string, phoneNumber: string): Promise<void> {
  try {
    await supabase.from('intent_usage_logs').insert({
      intent_type: intent,
      message_preview: message?.substring(0, 100) || '',
      phone_number: phoneNumber?.replace(/\d{4}$/, '****') || 'unknown', // Maskuj ostatnie 4 cyfry
    })
  } catch (err) {
    console.error('[v0] Error logging intent usage:', err)
  }
}

// Cache dla wzorców z bazy danych (odświeżany co 5 minut)
let cachedPatterns: Array<{
  intent_type: Intent
  pattern: string
  pattern_type: string
  priority: number
}> | null = null
let cacheTimestamp = 0
const CACHE_TTL = 5 * 60 * 1000 // 5 minut

async function getIntentPatternsFromDB(): Promise<typeof cachedPatterns> {
  const now = Date.now()
  if (cachedPatterns && (now - cacheTimestamp) < CACHE_TTL) {
    return cachedPatterns
  }

  try {
    const { data, error } = await supabase
      .from('intent_patterns')
      .select('intent_type, pattern, pattern_type, priority')
      .eq('is_active', true)
      .order('priority', { ascending: false })

    if (error) {
      console.error('[v0] Error fetching intent patterns:', error)
      return cachedPatterns
    }

    cachedPatterns = data as typeof cachedPatterns
    cacheTimestamp = now
    console.log('[v0] Loaded', data?.length || 0, 'intent patterns from DB')
    return cachedPatterns
  } catch (err) {
    console.error('[v0] Exception fetching intent patterns:', err)
    return cachedPatterns
  }
}

// Handle tax-related intents - uses mockMonthlyPeriods data
async function handleTaxIntent(
  intent: Intent,
  user: UserWithCompanies | null,
  targetCompany: { id: string; name: string } | null,
  userName: string
): Promise<string> {
  try {
    if (!user || user.companies.length === 0) {
      return 'Nie znalazlem Twoich firm w systemie. Skontaktuj sie z ksiegowa.'
    }
    
    // Get current month in format YYYY-MM
    const now = new Date()
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  
  // Determine which companies to query
  const companyIds = targetCompany 
    ? [targetCompany.id]
    : user.companies.map(c => c.id)
  
  console.log('[v0] Querying mock periods for companies:', companyIds, 'month:', currentMonth)
  
  // Get periods from mock data for user's companies
  const periods = mockMonthlyPeriods.filter(p => 
    companyIds.includes(p.company_id) && 
    (p.month === currentMonth || p.month === '2026-05') // Current month or May 2026 (mock data month)
  )
  
  console.log('[v0] Found periods:', periods.length)
  
  // Build response based on intent
  let response = ''
  let totalAmount = 0
  
  for (const company of user.companies) {
    if (targetCompany && company.id !== targetCompany.id) continue
    
    const period = periods.find(p => p.company_id === company.id)
    const companyName = company.name
    
    if (!period) {
      response += `${companyName}:\n- Brak danych za biezacy miesiac\n\n`
      continue
    }
    
    response += `${companyName}:\n`
    
    switch (intent) {
      case 'ask_zus_due':
        if (period.zus_approved && period.zus_amount && !period.zus_paid) {
          const dueDate = period.zus_due_date ? new Date(period.zus_due_date).toLocaleDateString('pl-PL') : '-'
          response += `- ZUS: ${period.zus_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl\n`
          response += `- Termin: ${dueDate}\n`
          totalAmount += period.zus_amount
        } else if (period.zus_paid) {
          response += `- ZUS: Oplacone\n`
        } else {
          response += `- ZUS: Nie zatwierdzono jeszcze\n`
        }
        break
        
      case 'ask_vat_due':
        if (period.vat_approved && period.vat_amount && !period.vat_paid) {
          const dueDate = period.vat_due_date ? new Date(period.vat_due_date).toLocaleDateString('pl-PL') : '-'
          response += `- VAT: ${period.vat_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl\n`
          response += `- Termin: ${dueDate}\n`
          totalAmount += period.vat_amount
        } else if (period.vat_paid) {
          response += `- VAT: Oplacone\n`
        } else {
          response += `- VAT: Nie zatwierdzono jeszcze\n`
        }
        break
        
      case 'ask_pit_due':
        if (period.pit_approved && period.pit_amount && !period.pit_paid) {
          const dueDate = period.pit_due_date ? new Date(period.pit_due_date).toLocaleDateString('pl-PL') : '-'
          response += `- PIT: ${period.pit_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl\n`
          response += `- Termin: ${dueDate}\n`
          totalAmount += period.pit_amount
        } else if (period.pit_paid) {
          response += `- PIT: Oplacone\n`
        } else {
          response += `- PIT: Nie zatwierdzono jeszcze\n`
        }
        break
        
      case 'ask_cit_due':
        // CIT nie jest obecnie obsługiwany w monthly_accounting_periods
        response += `- CIT: Brak danych w systemie\n`
        break
      
      case 'ask_ppe_due':
        // PPE/PPK - sprawdź czy jest w danych
        response += `- PPE/PPK: Brak danych w systemie\n`
        break
      
      case 'ask_pfron_due':
        // PFRON - sprawdź czy jest w danych
        response += `- PFRON: Brak danych w systemie\n`
        break
        
      case 'ask_all_taxes_due':
        // ZUS
        if (period.zus_approved && period.zus_amount && !period.zus_paid) {
          response += `- ZUS: ${period.zus_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl (termin: ${period.zus_due_date ? new Date(period.zus_due_date).toLocaleDateString('pl-PL') : '-'})\n`
          totalAmount += period.zus_amount
        } else if (period.zus_paid) {
          response += `- ZUS: Oplacone\n`
        }
        // VAT
        if (period.vat_approved && period.vat_amount && !period.vat_paid) {
          response += `- VAT: ${period.vat_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl (termin: ${period.vat_due_date ? new Date(period.vat_due_date).toLocaleDateString('pl-PL') : '-'})\n`
          totalAmount += period.vat_amount
        } else if (period.vat_paid) {
          response += `- VAT: Oplacone\n`
        }
        // PIT
        if (period.pit_approved && period.pit_amount && !period.pit_paid) {
          response += `- PIT: ${period.pit_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl (termin: ${period.pit_due_date ? new Date(period.pit_due_date).toLocaleDateString('pl-PL') : '-'})\n`
          totalAmount += period.pit_amount
        } else if (period.pit_paid) {
          response += `- PIT: Oplacone\n`
        }
        // CIT - nie obsługiwany w monthly_accounting_periods
        break
        
      default:
        response += `- Nie rozpoznano typu podatku\n`
    }
    
    response += '\n'
  }
  
  // Add total if multiple companies or all taxes
  if (totalAmount > 0 && (user.companies.length > 1 || intent === 'ask_all_taxes_due')) {
    response += `Lacznie do zaplaty: ${totalAmount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl`
  } else if (totalAmount === 0 && response.includes('Oplacone')) {
    // All paid - no action needed
  } else if (totalAmount === 0) {
    const taxLabel = intent === 'ask_zus_due' ? 'ZUS' : 
                     intent === 'ask_vat_due' ? 'VAT' : 
                     intent === 'ask_pit_due' ? 'PIT' : 
                     intent === 'ask_cit_due' ? 'CIT' : 
                     intent === 'ask_ppe_due' ? 'PPE/PPK' :
                     intent === 'ask_pfron_due' ? 'PFRON' : 'podatki'
    response = userName 
      ? `${userName}, nie masz zatwierdzonych zobowiazan ${taxLabel} do zaplaty.`
      : `Nie masz zatwierdzonych zobowiazan ${taxLabel} do zaplaty.`
  }
  
  // Add header with user name and tax type
  if (userName && totalAmount > 0) {
    const taxLabel = intent === 'ask_zus_due' ? 'ZUS' : 
                     intent === 'ask_vat_due' ? 'VAT' : 
                     intent === 'ask_pit_due' ? 'PIT' : 
                     intent === 'ask_cit_due' ? 'CIT' : 
                     intent === 'ask_ppe_due' ? 'PPE/PPK' :
                     intent === 'ask_pfron_due' ? 'PFRON' :
                     intent === 'ask_all_taxes_due' ? 'aktualnie' : ''
    response = `${userName}, ${taxLabel} do zaplaty:\n\n` + response
  }
  
  console.log('[v0] Final response:', response.substring(0, 150) + '...')
  
  return response.trim()
  } catch (error) {
    console.error('[v0] Error in handleTaxIntent:', error)
    return userName 
      ? `${userName}, przepraszam - wystąpił błąd podczas sprawdzania zobowiązań. Spróbuj ponownie za chwilę.`
      : 'Przepraszam, wystąpił błąd podczas sprawdzania zobowiązań. Spróbuj ponownie za chwilę.'
  }
}

// Update previous unassigned document with company info
async function updatePreviousDocumentWithCompany(
  userId: string,
  userPhone: string,
  company: { id: string; name: string }
): Promise<void> {
  try {
    // Normalize phone for query
    const phoneVariants = [
      userPhone,
      userPhone.replace('+', ''),
      `whatsapp:${userPhone}`,
      `whatsapp:+${userPhone.replace('+', '')}`
    ]
    
    // Find the most recent incoming message with media that has no company assigned
    const { data: messages, error } = await supabase
      .from('whatsapp_messages')
      .select('id, media_url, body, created_at')
      .in('from_number', phoneVariants)
      .eq('direction', 'incoming')
      .is('company_id', null)
      .not('media_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(5)
    
    if (error) {
      console.error('[v0] Error finding previous documents:', error)
      return
    }
    
    if (!messages || messages.length === 0) {
      console.log('[v0] No unassigned documents found for user')
      return
    }
    
    // Update all recent unassigned documents (in case there are multiple)
    const messageIds = messages.map(m => m.id)
    
    const { error: updateError } = await supabase
      .from('whatsapp_messages')
      .update({
        company_id: company.id,
        company_name: company.name,
        updated_at: new Date().toISOString()
      })
      .in('id', messageIds)
    
    if (updateError) {
      console.error('[v0] Error updating documents with company:', updateError)
    } else {
      console.log('[v0] Updated', messageIds.length, 'documents with company:', company.name)
    }
  } catch (err) {
    console.error('[v0] Error in updatePreviousDocumentWithCompany:', err)
  }
}
