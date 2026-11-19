// Meta (Facebook/Instagram) Ads Integration

import { BaseIntegration, IntegrationConfig, IntegrationToken, SyncResult } from './base-integration'

interface MetaAdsConfig extends IntegrationConfig {
  apiVersion: string
}

export class MetaAdsIntegration extends BaseIntegration {
  private readonly META_AUTH_URL = 'https://www.facebook.com/v18.0/dialog/oauth'
  private readonly META_TOKEN_URL = 'https://graph.instagram.com/v18.0/oauth/access_token'
  private readonly META_API_URL = 'https://graph.instagram.com/v18.0'
  private apiVersion: string

  constructor(companyId: string, config: MetaAdsConfig) {
    super(companyId, 'meta_ads', config)
    this.apiVersion = config.apiVersion
  }

  getAuthorizationUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      scope: this.config.scopes.join(','),
      state,
      response_type: 'code',
      auth_type: 'rerequest',
    })

    return `${this.META_AUTH_URL}?${params.toString()}`
  }

  async exchangeCodeForToken(code: string): Promise<IntegrationToken> {
    const response = await this.fetchWithRetry(`${this.META_TOKEN_URL}`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code,
        redirect_uri: this.config.redirectUri,
      }).toString(),
    })

    const data = await response.json() as {
      access_token: string
      token_type: string
    }

    const token: IntegrationToken = {
      accessToken: data.access_token,
      expiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000), // 60 days
      scopes: this.config.scopes,
    }

    await this.saveToken(token)
    return token
  }

  async refreshAccessToken(): Promise<IntegrationToken> {
    const token = await this.loadToken()

    if (!token) {
      throw new Error('[Meta Ads] No valid token available')
    }

    // Meta access tokens don't expire as long as they're used, but we can refresh
    // by extending them if they're older than 30 days
    return token
  }

  async getAccountInfo(): Promise<{ accountId: string; accountName: string }> {
    const token = await this.loadToken()

    if (!token) {
      throw new Error('[Meta Ads] No valid token available')
    }

    const response = await this.fetchWithRetry(`${this.META_API_URL}/me?fields=id,name`, {
      headers: this.createAuthHeader(token.accessToken),
    })

    const data = await response.json() as { id: string; name: string }

    return {
      accountId: data.id,
      accountName: data.name || `Meta Ads - ${data.id}`,
    }
  }

  async syncData(): Promise<SyncResult> {
    await this.updateSyncStatus('syncing')

    try {
      const token = await this.loadToken()

      if (!token) {
        throw new Error('[Meta Ads] No valid token available')
      }

      const accountInfo = await this.getAccountInfo()

      // Fetch ad account insights
      const response = await this.fetchWithRetry(
        `${this.META_API_URL}/${accountInfo.accountId}/insights?fields=spend,impressions,clicks,actions,action_values&date_preset=last_30d`,
        {
          headers: this.createAuthHeader(token.accessToken),
        }
      )

      const data = await response.json() as {
        data: Array<{
          spend: string
          impressions: string
          clicks: string
          actions: Array<{ action_type: string; value: string }>
          action_values: Array<{ action_type: string; value: string }>
        }>
      }

      if (!data.data || data.data.length === 0) {
        return {
          success: true,
          itemsProcessed: 0,
          lastSyncTime: new Date(),
        }
      }

      const insights = data.data[0]
      const spend = parseFloat(insights.spend || '0')
      const conversions = insights.actions?.reduce((sum, a) => sum + parseFloat(a.value || '0'), 0) || 0
      const conversionValue = insights.action_values?.reduce((sum, a) => sum + parseFloat(a.value || '0'), 0) || 0

      const now = new Date()
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)

      // Record ad spend
      await this.recordExpense('ads', 'Meta Ads (Facebook/Instagram)', spend, monthStart, monthEnd, {
        description: `Impressions: ${insights.impressions} | Clicks: ${insights.clicks}`,
      })

      // Record conversion value as revenue
      if (conversionValue > 0) {
        await this.recordRevenue('ads', 'Meta Ads - Conversions', conversionValue, monthStart, monthEnd, {
          description: `Conversions: ${conversions}`,
        })
      }

      await this.updateSyncStatus('success')

      return {
        success: true,
        itemsProcessed: 1,
        lastSyncTime: new Date(),
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      await this.updateSyncStatus('error', errorMessage)

      return {
        success: false,
        itemsProcessed: 0,
        error: errorMessage,
        lastSyncTime: new Date(),
      }
    }
  }
}

// ============================================
// LinkedIn Ads Integration
// ============================================

interface LinkedInAdsConfig extends IntegrationConfig {
  organizationId: string
}

export class LinkedInAdsIntegration extends BaseIntegration {
  private readonly LINKEDIN_AUTH_URL = 'https://www.linkedin.com/oauth/v2/authorization'
  private readonly LINKEDIN_TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken'
  private readonly LINKEDIN_API_URL = 'https://api.linkedin.com/v2'
  private organizationId: string

  constructor(companyId: string, config: LinkedInAdsConfig) {
    super(companyId, 'linkedin_ads', config)
    this.organizationId = config.organizationId
  }

  getAuthorizationUrl(state: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      scope: this.config.scopes.join(' '),
      state,
    })

    return `${this.LINKEDIN_AUTH_URL}?${params.toString()}`
  }

  async exchangeCodeForToken(code: string): Promise<IntegrationToken> {
    const response = await this.fetchWithRetry(this.LINKEDIN_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        redirect_uri: this.config.redirectUri,
      }).toString(),
    })

    const data = await response.json() as {
      access_token: string
      expires_in: number
    }

    const token: IntegrationToken = {
      accessToken: data.access_token,
      expiresAt: new Date(Date.now() + data.expires_in * 1000),
      scopes: this.config.scopes,
    }

    await this.saveToken(token)
    return token
  }

  async refreshAccessToken(): Promise<IntegrationToken> {
    // LinkedIn doesn't provide refresh tokens, need to re-authenticate
    throw new Error('[LinkedIn Ads] Token refresh not supported, re-authentication required')
  }

  async getAccountInfo(): Promise<{ accountId: string; accountName: string }> {
    const token = await this.loadToken()

    if (!token) {
      throw new Error('[LinkedIn Ads] No valid token available')
    }

    return {
      accountId: this.organizationId,
      accountName: `LinkedIn Ads - ${this.organizationId}`,
    }
  }

  async syncData(): Promise<SyncResult> {
    await this.updateSyncStatus('syncing')

    try {
      const token = await this.loadToken()

      if (!token) {
        throw new Error('[LinkedIn Ads] No valid token available')
      }

      // Fetch campaign analytics
      const response = await this.fetchWithRetry(
        `${this.LINKEDIN_API_URL}/adAnalyticsByOrganization?q=organization&organizations=List(${this.organizationId})&timeGranularity=DAILY&dateRange.start=1609459200000&dateRange.end=${Date.now()}`,
        {
          headers: this.createAuthHeader(token.accessToken),
        }
      )

      const data = await response.json() as {
        elements: Array<{
          spend: number
          clicks: number
          impressions: number
          conversions: number
        }>
      }

      const now = new Date()
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)

      let totalSpend = 0
      let totalConversions = 0

      for (const element of data.elements || []) {
        totalSpend += element.spend || 0
        totalConversions += element.conversions || 0
      }

      // Record expenses
      if (totalSpend > 0) {
        await this.recordExpense('ads', 'LinkedIn Ads', totalSpend, monthStart, monthEnd, {
          description: `Impressions: ${data.elements?.reduce((sum, e) => sum + (e.impressions || 0), 0) || 0}`,
        })
      }

      // Record conversions as revenue
      if (totalConversions > 0) {
        await this.recordRevenue('ads', 'LinkedIn Ads - Conversions', totalConversions * 100, monthStart, monthEnd, {
          description: `Conversions: ${totalConversions}`,
        })
      }

      await this.updateSyncStatus('success')

      return {
        success: true,
        itemsProcessed: 1,
        lastSyncTime: new Date(),
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      await this.updateSyncStatus('error', errorMessage)

      return {
        success: false,
        itemsProcessed: 0,
        error: errorMessage,
        lastSyncTime: new Date(),
      }
    }
  }
}

// ============================================
// TikTok Ads Integration
// ============================================

export class TikTokAdsIntegration extends BaseIntegration {
  private readonly TIKTOK_AUTH_URL = 'https://business-api.tiktok.com/portal/authorize'
  private readonly TIKTOK_TOKEN_URL = 'https://business-api.tiktok.com/open_api/v1.2/oauth2/token'
  private readonly TIKTOK_API_URL = 'https://business-api.tiktok.com/open_api/v1.2'

  constructor(companyId: string, config: IntegrationConfig) {
    super(companyId, 'tiktok_ads', config)
  }

  getAuthorizationUrl(state: string): string {
    const params = new URLSearchParams({
      client_key: this.config.clientId,
      response_type: 'code',
      scope: this.config.scopes.join(','),
      redirect_uri: this.config.redirectUri,
      state,
    })

    return `${this.TIKTOK_AUTH_URL}?${params.toString()}`
  }

  async exchangeCodeForToken(code: string): Promise<IntegrationToken> {
    const response = await this.fetchWithRetry(this.TIKTOK_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_code: code,
        client_key: this.config.clientId,
        client_secret: this.config.clientSecret,
      }),
    })

    const data = await response.json() as {
      data: {
        access_token: string
        refresh_token: string
        expires_in: number
      }
    }

    const token: IntegrationToken = {
      accessToken: data.data.access_token,
      refreshToken: data.data.refresh_token,
      expiresAt: new Date(Date.now() + data.data.expires_in * 1000),
      scopes: this.config.scopes,
    }

    await this.saveToken(token)
    return token
  }

  async refreshAccessToken(): Promise<IntegrationToken> {
    const token = await this.loadToken()

    if (!token?.refreshToken) {
      throw new Error('[TikTok Ads] No refresh token available')
    }

    const response = await this.fetchWithRetry(this.TIKTOK_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_key: this.config.clientId,
        client_secret: this.config.clientSecret,
        refresh_token: token.refreshToken,
        grant_type: 'refresh_token',
      }),
    })

    const data = await response.json() as {
      data: {
        access_token: string
        refresh_token: string
        expires_in: number
      }
    }

    const newToken: IntegrationToken = {
      accessToken: data.data.access_token,
      refreshToken: data.data.refresh_token,
      expiresAt: new Date(Date.now() + data.data.expires_in * 1000),
      scopes: token.scopes,
    }

    await this.saveToken(newToken)
    return newToken
  }

  async getAccountInfo(): Promise<{ accountId: string; accountName: string }> {
    const token = await this.loadToken()

    if (!token) {
      throw new Error('[TikTok Ads] No valid token available')
    }

    const response = await this.fetchWithRetry(`${this.TIKTOK_API_URL}/advertiser/get/`, {
      method: 'GET',
      headers: this.createAuthHeader(token.accessToken),
    })

    const data = await response.json() as {
      data: {
        list: Array<{ advertiser_id: string; advertiser_name: string }>
      }
    }

    if (!data.data?.list || data.data.list.length === 0) {
      throw new Error('[TikTok Ads] No advertiser accounts found')
    }

    const advertiser = data.data.list[0]

    return {
      accountId: advertiser.advertiser_id,
      accountName: advertiser.advertiser_name,
    }
  }

  async syncData(): Promise<SyncResult> {
    await this.updateSyncStatus('syncing')

    try {
      const token = await this.loadToken()

      if (!token) {
        throw new Error('[TikTok Ads] No valid token available')
      }

      const accountInfo = await this.getAccountInfo()

      const now = new Date()
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)

      // Fetch ad performance data
      const response = await this.fetchWithRetry(`${this.TIKTOK_API_URL}/analytics/`, {
        method: 'POST',
        headers: this.createAuthHeader(token.accessToken),
        body: JSON.stringify({
          advertiser_id: accountInfo.accountId,
          start_date: monthStart.toISOString().split('T')[0],
          end_date: monthEnd.toISOString().split('T')[0],
          fields: ['spend', 'impressions', 'clicks', 'conversions'],
        }),
      })

      const data = await response.json() as {
        data: {
          data: Array<{
            spend: number
            impressions: number
            clicks: number
            conversions: number
          }>
        }
      }

      let totalSpend = 0
      let totalConversions = 0

      for (const item of data.data?.data || []) {
        totalSpend += item.spend || 0
        totalConversions += item.conversions || 0
      }

      // Record expenses
      if (totalSpend > 0) {
        await this.recordExpense('ads', 'TikTok Ads', totalSpend, monthStart, monthEnd)
      }

      // Record conversions
      if (totalConversions > 0) {
        await this.recordRevenue('ads', 'TikTok Ads - Conversions', totalConversions * 50, monthStart, monthEnd, {
          description: `Conversions: ${totalConversions}`,
        })
      }

      await this.updateSyncStatus('success')

      return {
        success: true,
        itemsProcessed: 1,
        lastSyncTime: new Date(),
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      await this.updateSyncStatus('error', errorMessage)

      return {
        success: false,
        itemsProcessed: 0,
        error: errorMessage,
        lastSyncTime: new Date(),
      }
    }
  }
}
