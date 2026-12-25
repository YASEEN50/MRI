// =============================================================================
// src/infrastructure/pi-network/pi-sdk.service.ts
// Pi Network SDK — server-side verification
// =============================================================================

import { getPiNetworkApiKey, isPiSandboxMode } from '@/lib/pi/pi-api-key'
import { verifyPiAccessToken } from '@/lib/pi/verify-access-token'

export interface PiUserInfo {
  uid: string
  username: string
  roles: string[]
}

export class PiSdkService {
  private readonly apiKey: string
  private readonly baseUrl = 'https://api.minepi.com'
  private readonly isSandbox: boolean

  constructor() {
    this.apiKey = getPiNetworkApiKey() ?? ''
    this.isSandbox = isPiSandboxMode()
  }

  private get headers() {
    return {
      Authorization: `Key ${this.apiKey}`,
      'Content-Type': 'application/json',
    }
  }

  // -------------------------------------------------------------------------
  // Verify Pi access token (received from frontend Pi SDK)
  // -------------------------------------------------------------------------
  async verifyAccessToken(accessToken: string): Promise<PiUserInfo | null> {
    const me = await verifyPiAccessToken(accessToken)
    if (!me) return null
    return { uid: me.uid, username: me.username, roles: [] }
  }

  // -------------------------------------------------------------------------
  // Sandbox: تجاهل التحقق وإرجاع بيانات وهمية
  // -------------------------------------------------------------------------
  async verifySandboxToken(accessToken: string): Promise<PiUserInfo> {
    // في وضع الـ sandbox، Pi SDK يُرجع token مؤقت
    // نستخدمه مباشرة بدون verification حقيقي
    return {
      uid: `sandbox-${accessToken.slice(0, 8)}`,
      username: `sandbox_user_${accessToken.slice(0, 6)}`,
      roles: ['member'],
    }
  }
}
