import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { put } from '@vercel/blob'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// POST /api/migrate-media - migruje obrazy z Twilio do Vercel Blob
export async function POST(request: NextRequest) {
  try {
    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN

    if (!accountSid || !authToken) {
      return NextResponse.json({ error: 'Missing Twilio credentials' }, { status: 500 })
    }

    // Pobierz wszystkie wiadomości z media_url z Twilio (nie blob)
    const { data: messages, error } = await supabase
      .from('whatsapp_messages')
      .select('id, media_url, media_type')
      .not('media_url', 'is', null)
      .like('media_url', '%api.twilio.com%')
      .limit(50)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (!messages || messages.length === 0) {
      return NextResponse.json({ message: 'No Twilio media to migrate', migrated: 0 })
    }

    const results: { id: string; success: boolean; newUrl?: string; error?: string }[] = []

    for (const msg of messages) {
      try {
        // Pobierz obraz z Twilio
        const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
        const response = await fetch(msg.media_url, {
          headers: {
            'Authorization': `Basic ${auth}`,
          },
        })

        if (!response.ok) {
          results.push({ id: msg.id, success: false, error: `Twilio returned ${response.status}` })
          continue
        }

        const mediaBuffer = await response.arrayBuffer()
        const contentType = response.headers.get('content-type') || msg.media_type || 'image/jpeg'
        const extension = contentType.split('/')[1] || 'jpg'
        const filename = `whatsapp/migrated-${msg.id}.${extension}`

        // Upload do Vercel Blob
        const blob = await put(filename, mediaBuffer, {
          access: 'public',
          contentType,
        })

        // Zaktualizuj rekord w bazie
        const { error: updateError } = await supabase
          .from('whatsapp_messages')
          .update({ media_url: blob.url, updated_at: new Date().toISOString() })
          .eq('id', msg.id)

        if (updateError) {
          results.push({ id: msg.id, success: false, error: updateError.message })
        } else {
          results.push({ id: msg.id, success: true, newUrl: blob.url })
        }
      } catch (err) {
        results.push({ id: msg.id, success: false, error: String(err) })
      }
    }

    const migrated = results.filter(r => r.success).length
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
