import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { isAllowedTwilioMediaUrl } from '@/lib/whatsapp/twilio-security'

// POST /api/migrate-media - migruje obrazy z Twilio do Vercel Blob
export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  try {
    const supabase = createServiceRoleClient()
    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN

    console.log('[v0] Migration: Starting media migration')

    if (!accountSid || !authToken) {
      console.error('[v0] Migration: Missing Twilio credentials')
      return NextResponse.json({ error: 'Missing Twilio credentials' }, { status: 500 })
    }

    // Test credentials first
    const testAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
    console.log('[v0] Migration: Testing Twilio API credentials...')
    
    const testResponse = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}.json`, {
      headers: {
        'Authorization': `Basic ${testAuth}`,
      },
    })
    
    if (!testResponse.ok) {
      const errorText = await testResponse.text()
      console.error('[v0] Migration: Twilio credential test FAILED:', testResponse.status, errorText.substring(0, 200))
      return NextResponse.json({ 
        error: 'Invalid Twilio credentials',
        twilioStatus: testResponse.status
      }, { status: 401 })
    }
    
    console.log('[v0] Migration: Twilio credentials VALID!')

    // Pobierz wszystkie wiadomości z media_url z Twilio (nie blob)
    const { data: messages, error } = await supabase
      .from('whatsapp_messages')
      .select('id, media_url, media_content_type')
      .not('media_url', 'is', null)
      .like('media_url', '%api.twilio.com%')
      .limit(50)

    if (error) {
      console.error('[v0] Migration: Database error:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    console.log('[v0] Migration: Found', messages?.length || 0, 'messages with Twilio URLs')

    if (!messages || messages.length === 0) {
      return NextResponse.json({ message: 'No Twilio media to migrate', migrated: 0 })
    }

    const results: { id: string; success: boolean; newUrl?: string; error?: string }[] = []

    for (const msg of messages) {
      try {
        console.log(`[v0] Migration: Processing message ${msg.id}`)
        console.log(`[v0] Migration: Original URL: ${msg.media_url?.substring(0, 80)}...`)
        
        // Klucz Twilio tylko dla adresów api.twilio.com naszego konta
        if (!isAllowedTwilioMediaUrl(msg.media_url)) {
          results.push({ id: msg.id, success: false, error: 'Adres spoza Twilio' })
          continue
        }
        // Pobierz obraz z Twilio
        const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
        const response = await fetch(msg.media_url, {
          headers: {
            'Authorization': `Basic ${auth}`,
          },
        })

        console.log(`[v0] Migration: Twilio response status: ${response.status}`)

        if (!response.ok) {
          const errorText = await response.text()
          console.error(`[v0] Migration: Twilio error: ${errorText.substring(0, 200)}`)
          results.push({ id: msg.id, success: false, error: `Twilio returned ${response.status}` })
          continue
        }

        const mediaBuffer = await response.arrayBuffer()
        const contentType = response.headers.get('content-type') || msg.media_content_type || 'image/jpeg'
        const extension = (contentType.split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 10) || 'bin'
        const filename = `whatsapp/migrated-${msg.id}-${Date.now()}.${extension}`

        console.log(`[v0] Migration: Downloaded ${mediaBuffer.byteLength} bytes, uploading to Blob as ${filename}`)

        // Upload do Vercel Blob
        const blob = await putPrivateFile(filename, mediaBuffer, contentType)

        console.log(`[v0] Migration: Uploaded to Blob: ${blob.url}`)

        // Zaktualizuj rekord w bazie - zapisz w obu polach
        const { error: updateError } = await supabase
          .from('whatsapp_messages')
          .update({ 
            media_url: blob.url,
            stored_file_url: blob.url,
            file_name: filename,
            updated_at: new Date().toISOString() 
          })
          .eq('id', msg.id)

        if (updateError) {
          console.error(`[v0] Migration: DB update error: ${updateError.message}`)
          results.push({ id: msg.id, success: false, error: updateError.message })
        } else {
          console.log(`[v0] Migration: Successfully migrated ${msg.id}`)
          results.push({ id: msg.id, success: true, newUrl: blob.url })
        }
      } catch (err) {
        console.error(`[v0] Migration: Error processing ${msg.id}:`, err)
        results.push({ id: msg.id, success: false, error: String(err) })
      }
    }

    const migrated = results.filter(r => r.success).length
    console.log(`[v0] Migration: Completed - ${migrated}/${messages.length} migrated`)
    
    return NextResponse.json({ 
      message: `Migrated ${migrated} of ${messages.length} media files`,
      migrated,
      total: messages.length,
      results 
    })

  } catch (error) {
    console.error('[v0] Migration error:', error)
    return NextResponse.json({ error: 'Migration failed' }, { status: 500 })
  }
}

// GET - sprawdza ile mediów wymaga migracji
export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const supabase = createServiceRoleClient()
  try {
    const { data, error } = await supabase
      .from('whatsapp_messages')
      .select('id, media_url')
      .not('media_url', 'is', null)
      .like('media_url', '%api.twilio.com%')

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ 
      pendingMigration: data?.length || 0,
      message: `${data?.length || 0} media files need migration from Twilio to Vercel Blob`
    })
  } catch (error) {
    return NextResponse.json({ error: 'Check failed' }, { status: 500 })
  }
}
