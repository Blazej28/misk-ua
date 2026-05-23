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
    
    // Extract media URLs if present (e.g., photos of invoices)
    let mediaUrl: string | null = null
    let mediaContentType: string | null = null
    let blobUrl: string | null = null
    
    if (numMedia > 0) {
      const twilioMediaUrl = formData.get('MediaUrl0') as string
      mediaContentType = formData.get('MediaContentType0') as string
      
      // Download media from Twilio and upload to Vercel Blob for permanent storage
      try {
        const accountSidEnv = process.env.TWILIO_ACCOUNT_SID
        const authToken = process.env.TWILIO_AUTH_TOKEN
        
        if (accountSidEnv && authToken && twilioMediaUrl) {
          const auth = Buffer.from(`${accountSidEnv}:${authToken}`).toString('base64')
          const mediaResponse = await fetch(twilioMediaUrl, {
            headers: {
              'Authorization': `Basic ${auth}`,
            },
          })
          
          if (mediaResponse.ok) {
            const mediaBuffer = await mediaResponse.arrayBuffer()
            const extension = mediaContentType?.split('/')[1] || 'jpg'
            const filename = `whatsapp/${messageSid}-${Date.now()}.${extension}`
            
            // Upload to Vercel Blob
            const blob = await put(filename, mediaBuffer, {
              access: 'public',
              contentType: mediaContentType || 'image/jpeg',
            })
            
            blobUrl = blob.url
            console.log('[v0] Media saved to Vercel Blob:', blobUrl)
          } else {
            console.error('[v0] Failed to download Twilio media:', mediaResponse.status)
          }
        }
      } catch (blobError) {
        console.error('[v0] Error saving media to blob:', blobError)
      }
      
      // Use blob URL if available, otherwise keep original Twilio URL
      mediaUrl = blobUrl || twilioMediaUrl
    }
    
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
    }
    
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
