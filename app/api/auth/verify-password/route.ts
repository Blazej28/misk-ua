import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { password, passwordHash } = body

    if (!password || !passwordHash) {
      return NextResponse.json({ valid: false, error: 'Missing password or hash' }, { status: 400 })
    }

    // Verify password using bcrypt
    const isValid = await bcrypt.compare(password, passwordHash)

    return NextResponse.json({ valid: isValid })
  } catch (error) {
    console.error('[v0] Password verification error:', error)
    return NextResponse.json({ valid: false, error: 'Verification failed' }, { status: 500 })
  }
}
