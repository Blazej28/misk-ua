'use server'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { put } from '@vercel/blob'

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
  
  // If document was sent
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
  
  // Check if user is responding with company selection (number or name)
  const companyNumber = parseInt(body?.trim())
  if (user && user.companies.length > 1 && companyNumber >= 1 && companyNumber <= user.companies.length) {
    const selectedCompany = user.companies[companyNumber - 1]
    
    // Find the most recent unassigned document (message with media_url) from this user
    await updatePreviousDocumentWithCompany(user.id, '+' + user.phone.replace('+', ''), selectedCompany)
    
    return `${greeting}zapisalem! Dokument zostal przypisany do firmy ${selectedCompany.name}.`
  }
  
  // Check if user typed company name directly
  if (user && user.companies.length > 1 && body?.trim()) {
    const typedCompany = matchCompanyFromMessage(body, user.companies)
    if (typedCompany) {
      await updatePreviousDocumentWithCompany(user.id, '+' + user.phone.replace('+', ''), typedCompany)
      return `${greeting}zapisalem! Dokument zostal przypisany do firmy ${typedCompany.name}.`
    }
  }
  
  if (lowerBody.includes('faktura') || lowerBody.includes('rachunek')) {
    return `${greeting}rozumiem, ze chodzi o fakture. Mozesz przeslac zdjecie dokumentu, a nasz system AI automatycznie go przetworzy.`
  }
  
  if (lowerBody.includes('vat') || lowerBody.includes('podatek')) {
    return `${greeting}pytanie o VAT/podatki zostalo przekazane do ksiegowej. Odpowiemy najszybciej jak to mozliwe.`
  }
  
  if (lowerBody.includes('status') || lowerBody.includes('rozliczenie')) {
    return `${greeting}sprawdzam status Twojego rozliczenia. Ksiegowa skontaktuje sie z Toba z aktualnymi informacjami.`
  }
  
  if (lowerBody.includes('pomoc') || lowerBody.includes('help')) {
    return `Twoja Super Ksiegowa - Pomoc

Mozesz:
- Wyslac zdjecie faktury lub paragonu
- Zapytac o status rozliczenia  
- Zadac pytanie o VAT lub podatki
- Poprosic o kontakt z ksiegowa

${user ? `Twoje firmy: ${user.companies.map(c => c.name).join(', ')}` : ''}

Jak moge Ci pomoc?`
  }
  
  // Default greeting
  if (userName) {
    return `Dzien dobry ${userName}! Jak moge Ci dzis pomoc? Mozesz wyslac zdjecie dokumentu lub zadac pytanie.`
  }
  
  return 'Dzien dobry! Jestem asystentem AI Twojej Super Ksiegowej. Jak moge Ci pomoc? Mozesz wyslac zdjecie dokumentu lub zadac pytanie.'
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
