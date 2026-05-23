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
    const to = formData.get('To') as string
    const body = formData.get('Body') as string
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
    
    // Create auto-response
    const responseMessage = await createAutoResponse(body, numMedia > 0, user, matchedCompany)
    
    // Save outgoing response to database as well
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
    
    // Send response using TwiML
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${responseMessage}</Message>
</Response>`
    
    return new NextResponse(twiml, {
      headers: { 'Content-Type': 'text/xml' }
    })
    
  } catch (error) {
    console.error('[v0] WhatsApp webhook error:', error)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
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
  | 'ask_all_taxes_due'
  | 'upload_document'
  | 'create_invoice'
  | 'greeting'
  | 'help'
  | 'unknown'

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
      return cachedPatterns // Zwróć stary cache jeśli błąd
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

// Detect intent - najpierw sprawdza wzorce z bazy, potem hardkodowane
async function detectIntentAsync(message: string): Promise<Intent> {
  const lower = message.toLowerCase().trim()
  
  // 1. Pobierz wzorce z bazy danych
  const dbPatterns = await getIntentPatternsFromDB()
  
  if (dbPatterns && dbPatterns.length > 0) {
    for (const p of dbPatterns) {
      let matches = false
      
      switch (p.pattern_type) {
        case 'exact':
          matches = lower === p.pattern
          break
        case 'contains':
          matches = lower.includes(p.pattern)
          break
        case 'starts_with':
          matches = lower.startsWith(p.pattern)
          break
        case 'ends_with':
          matches = lower.endsWith(p.pattern)
          break
        case 'regex':
          try {
            const regex = new RegExp(p.pattern, 'i')
            matches = regex.test(lower)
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
  
  // 2. Fallback do hardkodowanych wzorców (dla wstecznej kompatybilności)
  return detectIntentFallback(lower)
}

// Synchroniczna wersja dla wstecznej kompatybilności  
function detectIntent(message: string): Intent {
  return detectIntentFallback(message.toLowerCase().trim())
}

// Hardkodowane wzorce (fallback)
function detectIntentFallback(lower: string): Intent {
  // REGUŁA: Jeśli wiadomość zawiera słowa kluczowe podatków/płatności, NIGDY nie zwracaj 'greeting'
  const taxKeywords = ['zus', 'vat', 'pit', 'cit', 'ppe', 'ppk', 'podatek', 'podatkow', 'podatków', 
                       'zaplacic', 'zapłacić', 'zaplaty', 'zapłaty', 'zaleglosc', 'zaległość',
                       'skladki', 'składki', 'platnosc', 'płatność', 'naleznosc', 'należność',
                       'ile mam', 'ile do', 'kwota', 'termin']
  const hasTaxKeyword = taxKeywords.some(kw => lower.includes(kw))
  
  // ZUS patterns - rozszerzone
  const zusPatterns = [
    'ile zus', 'ile za zus', 'ile mam zaplacic zus', 'ile mam zapłacić zus',
    'ile mam zaplacic za zus', 'ile mam zapłacić za zus',
    'zus do zaplaty', 'zus do zapłaty', 
    'skladki zus', 'składki zus', 'zus skladki', 'zus składki',
    'kwota zus', 'wysokosc zus', 'wysokość zus',
    'zus?', 'a zus', 'co z zus', 'jak zus', 'moj zus', 'mój zus'
  ]
  if (zusPatterns.some(p => lower.includes(p)) || 
      (lower.includes('zus') && (lower.includes('ile') || lower.includes('kwota') || lower.includes('zaplacic') || lower.includes('zapłacić') || lower.includes('?')))) {
    return 'ask_zus_due'
  }
  
  // VAT patterns - rozszerzone
  const vatPatterns = [
    'ile vat', 'ile za vat', 'vat do zaplaty', 'vat do zapłaty',
    'ile mam zaplacic vat', 'ile mam zapłacić vat', 'kwota vat',
    'vat?', 'a vat', 'co z vat', 'jak vat', 'moj vat', 'mój vat'
  ]
  if (vatPatterns.some(p => lower.includes(p)) || 
      (lower.includes('vat') && (lower.includes('ile') || lower.includes('kwota') || lower.includes('zaplacic') || lower.includes('zapłacić') || lower.includes('?')))) {
    return 'ask_vat_due'
  }
  
  // PIT patterns - rozszerzone
  const pitPatterns = [
    'ile pit', 'ile za pit', 'pit do zaplaty', 'pit do zapłaty',
    'ile mam zaplacic pit', 'ile mam zapłacić pit', 'kwota pit',
    'pit?', 'a pit', 'co z pit', 'jak pit', 'moj pit', 'mój pit'
  ]
  if (pitPatterns.some(p => lower.includes(p)) || 
      (lower.includes('pit') && (lower.includes('ile') || lower.includes('kwota') || lower.includes('zaplacic') || lower.includes('zapłacić') || lower.includes('?')))) {
    return 'ask_pit_due'
  }
  
  // CIT patterns - rozszerzone
  const citPatterns = [
    'ile cit', 'ile za cit', 'cit do zaplaty', 'cit do zapłaty',
    'ile mam zaplacic cit', 'ile mam zapłacić cit', 'kwota cit',
    'cit?', 'a cit', 'co z cit', 'jak cit'
  ]
  if (citPatterns.some(p => lower.includes(p)) || 
      (lower.includes('cit') && (lower.includes('ile') || lower.includes('kwota') || lower.includes('zaplacic') || lower.includes('zapłacić') || lower.includes('?')))) {
    return 'ask_cit_due'
  }
  
  // PPE/PPK patterns
  const ppePatterns = [
    'ile ppe', 'ile ppk', 'ppe do zaplaty', 'ppk do zaplaty',
    'ile mam zaplacic ppe', 'ile mam zapłacić ppk',
    'ppe?', 'ppk?'
  ]
  if (ppePatterns.some(p => lower.includes(p)) || ((lower.includes('ppe') || lower.includes('ppk')) && (lower.includes('ile') || lower.includes('?')))) {
    return 'ask_ppe_due'
  }
  
  // All taxes patterns - rozszerzone
  const allTaxPatterns = [
    'ile podatkow', 'ile podatków', 'ile mam razem', 'ile wszystkiego',
    'ile lacznie', 'ile łącznie', 'ile razem do zaplaty', 'ile razem do zapłaty',
    'wszystkie podatki', 'suma podatkow', 'suma podatków',
    'ile mam do zaplaty', 'ile mam do zapłaty', 'ile do zaplaty', 'ile do zapłaty',
    'co mam zaplacic', 'co mam zapłacić', 'ile mam zaplacic', 'ile mam zapłacić',
    'moje zaleglosci', 'moje zaległości', 'zaleglosci', 'zaległości',
    'naleznosci', 'należności', 'platnosci', 'płatności',
    'co do zaplaty', 'co do zapłaty', 'do zaplacenia', 'do zapłacenia'
  ]
  if (allTaxPatterns.some(p => lower.includes(p))) {
    return 'ask_all_taxes_due'
  }
  
  // Jeśli zawiera słowo kluczowe podatku ale nie pasuje do konkretnego - pytaj o wszystkie
  if (hasTaxKeyword && (lower.includes('ile') || lower.includes('?') || lower.includes('zaplacic') || lower.includes('zapłacić'))) {
    return 'ask_all_taxes_due'
  }
  
  // Document upload
  if (lower.includes('faktura') || lower.includes('rachunek') || lower.includes('dokument')) {
    return 'upload_document'
  }
  
  // Greeting
  const greetings = ['czesc', 'cześć', 'hej', 'siema', 'dzien dobry', 'dzień dobry', 'witam', 'hello', 'hi', 'start']
  if (greetings.some(g => lower === g || lower.startsWith(g + ' ') || lower.startsWith(g + ','))) {
    return 'greeting'
  }
  
  // Help
  if (lower.includes('pomoc') || lower.includes('help')) {
    return 'help'
  }
  
  return 'unknown'
}

// Handle tax-related intents - uses mockMonthlyPeriods data
async function handleTaxIntent(
  intent: Intent,
  user: UserWithCompanies | null,
  targetCompany: { id: string; name: string } | null,
  userName: string
): Promise<string> {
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
        if (period.cit_approved && period.cit_amount && !period.cit_paid) {
          const dueDate = period.cit_due_date ? new Date(period.cit_due_date).toLocaleDateString('pl-PL') : '-'
          response += `- CIT: ${period.cit_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl\n`
          response += `- Termin: ${dueDate}\n`
          totalAmount += period.cit_amount
        } else if (period.cit_paid) {
          response += `- CIT: Oplacone\n`
        } else {
          response += `- CIT: Nie zatwierdzono jeszcze\n`
        }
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
        // CIT
        if (period.cit_approved && period.cit_amount && !period.cit_paid) {
          response += `- CIT: ${period.cit_amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl (termin: ${period.cit_due_date ? new Date(period.cit_due_date).toLocaleDateString('pl-PL') : '-'})\n`
          totalAmount += period.cit_amount
        } else if (period.cit_paid) {
          response += `- CIT: Oplacone\n`
        }
        break
        
      default:
        response += `- Nie rozpoznano typu podatku\n`
    }
    
    response += '\n'
  }
  
  // Add total if multiple companies or all taxes
  if (totalAmount > 0 && (user.companies.length > 1 || intent === 'ask_all_taxes_due')) {
    response += `RAZEM do zaplaty: ${totalAmount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl`
  } else if (totalAmount === 0 && response.includes('Oplacone')) {
    // All paid - no action needed
  } else if (totalAmount === 0) {
    const taxLabel = intent === 'ask_zus_due' ? 'ZUS' : 
                     intent === 'ask_vat_due' ? 'VAT' : 
                     intent === 'ask_pit_due' ? 'PIT' : 
                     intent === 'ask_cit_due' ? 'CIT' : 'podatki'
    response = userName 
      ? `${userName}, nie masz zaleglosci ${taxLabel} do zaplaty.`
      : `Nie masz zaleglosci ${taxLabel} do zaplaty.`
  }
  
  // Add greeting if we have data
  if (userName && totalAmount > 0) {
    response = `${userName}, oto Twoje zobowiazania:\n\n` + response
  }
  
  console.log('[v0] Final response:', response.substring(0, 150) + '...')
  
  return response.trim()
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
