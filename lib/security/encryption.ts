import crypto from 'crypto'

/**
 * Simple encryption/decryption utility for sensitive tokens
 * Uses server-side environment variable for encryption key
 */

const ALGORITHM = 'aes-256-gcm'

/**
 * Get encryption key from environment variable
 */
function getEncryptionKey(): Buffer {
  const keyEnv = process.env.KSEF_ENCRYPTION_KEY
  
  if (!keyEnv) {
    throw new Error('Brak konfiguracji szyfrowania KSeF na serwerze. Ustaw zmienną KSEF_ENCRYPTION_KEY.')
  }
  
  // If key is hex string, convert it; otherwise treat as raw key
  // Must be exactly 32 bytes for AES-256
  try {
    if (keyEnv.length === 64) {
      // Assume it's hex
      return Buffer.from(keyEnv, 'hex')
    } else if (keyEnv.length === 32) {
      // Assume it's raw UTF-8
      return Buffer.from(keyEnv, 'utf-8')
    } else {
      throw new Error('Klucz KSEF_ENCRYPTION_KEY musi mieć 32 bajty')
    }
  } catch (error) {
    throw new Error(`Błąd konfiguracji klucza: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Encrypt a token
 * Returns: "encrypted:<iv>:<authTag>:<encryptedData>" format
 */
export function encryptToken(token: string): string {
  try {
    const key = getEncryptionKey()
    const iv = crypto.randomBytes(16)
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
    
    let encrypted = cipher.update(token, 'utf-8', 'hex')
    encrypted += cipher.final('hex')
    
    const authTag = cipher.getAuthTag()
    
    // Return format: encrypted:<iv>:<authTag>:<encryptedData>
    return `encrypted:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`
  } catch (error) {
    throw new Error(`Błąd szyfrowania tokena: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Decrypt a token
 */
export function decryptToken(encryptedData: string): string {
  try {
    if (!encryptedData.startsWith('encrypted:')) {
      throw new Error('Zły format szyfrowanego tokena')
    }
    
    const key = getEncryptionKey()
    const parts = encryptedData.substring(10).split(':') // Remove "encrypted:" prefix
    
    if (parts.length !== 3) {
      throw new Error('Zły format szyfrowanego tokena')
    }
    
    const iv = Buffer.from(parts[0], 'hex')
    const authTag = Buffer.from(parts[1], 'hex')
    const encryptedToken = parts[2]
    
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)
    
    let decrypted = decipher.update(encryptedToken, 'hex', 'utf-8')
    decrypted += decipher.final('utf-8')
    
    return decrypted
  } catch (error) {
    throw new Error(`Błąd deszyfrowania tokena: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Check if a string is encrypted (starts with "encrypted:" prefix)
 */
export function isEncrypted(value: string): boolean {
  return value.startsWith('encrypted:')
}

/**
 * Generate a random string for session IDs, tokens, etc.
 * @param length Length of the random string in characters
 * @returns Random hex string
 */
export function generateRandomString(length: number = 32): string {
  const bytes = Math.ceil(length / 2)
  return crypto.randomBytes(bytes).toString('hex').substring(0, length)
}
