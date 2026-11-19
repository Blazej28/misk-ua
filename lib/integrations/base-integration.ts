// Base Integration Class - Abstract class for all external integrations
// Provides common functionality for OAuth, token refresh, error handling

import { createServiceRoleClient } from '@/lib/supabase/server'

export interface IntegrationConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
  scopes: string[]
}

export interface SyncResult {
  success: boolean
  itemsProcessed: number
  error?: string
  lastSyncTime: Date
}

export interface IntegrationToken {
  accessToken: string
  refreshToken?: string
  expiresAt?: Date
  scopes: string[]
}

export abstract class BaseIntegration {
  protected companyId: string
  protected provider: string
  protected config: IntegrationConfig
  protected token?: IntegrationToken

  constructor(companyId: string, provider: string, config: IntegrationConfig) {
    this.companyId = companyId
    this.provider = provider
    this.config = config
  }

  // ============================================
  // Abstract methods - must be implemented by subclasses
  // ============================================

  abstract getAuthorizationUrl(state: string): string
  abstract exchangeCodeForToken(code: string): Promise<IntegrationToken>
  abstract refreshAccessToken(): Promise<IntegrationToken>
  abstract syncData(): Promise<SyncResult>
  abstract getAccountInfo(): Promise<{ accountId: string; accountName: string }>

  // ============================================
  // Token Management
  // ============================================

  async loadToken(): Promise<IntegrationToken | null> {
    const supabase = createServiceRoleClient()

    const { data, error } = await supabase
      .from('external_integrations')
      .select('access_token, refresh_token, token_expires_at')
      .eq('company_id', this.companyId)
      .eq('provider', this.provider)
      .single()

    if (error || !data) {
      console.error(`[${this.provider}] Failed to load token:`, error)
      return null
    }

    this.token = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: data.token_expires_at ? new Date(data.token_expires_at) : undefined,
      scopes: this.config.scopes,
    }

    // Check if token is expired or about to expire (within 5 minutes)
    if (this.token.expiresAt && this.token.expiresAt.getTime() - Date.now() < 5 * 60 * 1000) {
      console.log(`[${this.provider}] Token expiring soon, refreshing...`)
      return await this.refreshAccessToken()
    }

    return this.token
  }

  async saveToken(token: IntegrationToken): Promise<void> {
    const supabase = createServiceRoleClient()

    const { error } = await supabase
      .from('external_integrations')
      .update({
        access_token: token.accessToken,
        refresh_token: token.refreshToken,
        token_expires_at: token.expiresAt?.toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('company_id', this.companyId)
      .eq('provider', this.provider)

    if (error) {
      console.error(`[${this.provider}] Failed to save token:`, error)
      throw error
    }

    this.token = token
  }

  // ============================================
  // Sync Status Tracking
  // ============================================

  async updateSyncStatus(status: 'idle' | 'syncing' | 'success' | 'error', error?: string): Promise<void> {
    const supabase = createServiceRoleClient()

    const updateData: any = {
      sync_status: status,
      updated_at: new Date().toISOString(),
    }

    if (status === 'success') {
      updateData.last_synced_at = new Date().toISOString()
      updateData.sync_error_message = null
    }

    if (error) {
      updateData.sync_error_message = error
    }

    const { error: updateError } = await supabase
      .from('external_integrations')
      .update(updateData)
      .eq('company_id', this.companyId)
      .eq('provider', this.provider)

    if (updateError) {
      console.error(`[${this.provider}] Failed to update sync status:`, updateError)
    }
  }

  // ============================================
  // Data Recording
  // ============================================

  async recordRevenue(
    sourceType: 'ads' | 'invoices' | 'manual' | 'other',
    sourceName: string,
    amount: number,
    periodStart: Date,
    periodEnd: Date,
    metadata?: { customerId?: string; description?: string; externalId?: string }
  ): Promise<void> {
    const supabase = createServiceRoleClient()

    const { error } = await supabase.from('revenue_sources').insert({
      company_id: this.companyId,
      external_integration_id: this.provider !== 'manual' ? undefined : null, // Set if from integration
      source_type: sourceType,
      source_name: sourceName,
      amount,
      currency: 'PLN',
      customer_id: metadata?.customerId,
      period_start: periodStart.toISOString().split('T')[0],
      period_end: periodEnd.toISOString().split('T')[0],
      recorded_date: new Date().toISOString().split('T')[0],
      description: metadata?.description,
      external_source_id: metadata?.externalId,
      is_verified: false,
    })

    if (error) {
      console.error(`[${this.provider}] Failed to record revenue:`, error)
      throw error
    }
  }

  async recordExpense(
    expenseType: 'ads' | 'salary' | 'operational' | 'tax' | 'other',
    expenseName: string,
    amount: number,
    periodStart: Date,
    periodEnd: Date,
    metadata?: { description?: string; externalId?: string }
  ): Promise<void> {
    const supabase = createServiceRoleClient()

    const { error } = await supabase.from('expense_sources').insert({
      company_id: this.companyId,
      external_integration_id: this.provider !== 'manual' ? undefined : null,
      expense_type: expenseType,
      expense_name: expenseName,
      amount,
      currency: 'PLN',
      period_start: periodStart.toISOString().split('T')[0],
      period_end: periodEnd.toISOString().split('T')[0],
      recorded_date: new Date().toISOString().split('T')[0],
      description: metadata?.description,
      external_expense_id: metadata?.externalId,
      is_verified: false,
    })

    if (error) {
      console.error(`[${this.provider}] Failed to record expense:`, error)
      throw error
    }
  }

  // ============================================
  // Error Handling & Retry Logic
  // ============================================

  protected async retryWithBackoff<T>(
    fn: () => Promise<T>,
    maxAttempts: number = 3,
    initialDelayMs: number = 1000
  ): Promise<T> {
    let lastError: Error | null = null

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn()
      } catch (error) {
        lastError = error as Error
        console.warn(
          `[${this.provider}] Attempt ${attempt}/${maxAttempts} failed: ${lastError.message}. Retrying in ${initialDelayMs}ms...`
        )

        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, initialDelayMs))
          initialDelayMs *= 2 // Exponential backoff
        }
      }
    }

    throw lastError
  }

  // ============================================
  // Utility Methods
  // ============================================

  protected async fetchWithRetry(
    url: string,
    options: RequestInit = {},
    maxAttempts: number = 3
  ): Promise<Response> {
    return this.retryWithBackoff(async () => {
      const response = await fetch(url, options)

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }

      return response
    }, maxAttempts)
  }

  protected createAuthHeader(token: string): HeadersInit {
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }
  }
}
