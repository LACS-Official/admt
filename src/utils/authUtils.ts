/**
 * 前端认证工具
 * 用于生成和管理用户行为统计API的认证信息
 */

import CryptoJS from 'crypto-js'
import { logService } from '../services/logService';


/**
 * 认证配置接口
 */
export interface AuthConfig {
  apiKey: string
  appId: string
  appSecret: string
  jwtToken?: string
  enableSignature: boolean
}

/**
 * 请求签名信息接口
 */
export interface RequestSignature {
  signature: string
  timestamp: number
  nonce: string
}

/**
 * 兼容实例风格调用的接口
 */
export interface AuthUtilsInstance {
  /** 初始化（获取JWT令牌） */
  initialize(userDeviceFingerprint?: string): Promise<void>
  /** 获取可用令牌（没有则尝试请求并返回） */
  getValidToken(): Promise<string | undefined>
  /** 刷新令牌 */
  refreshToken(): Promise<void>
}

/**
 * 认证工具类
 */
export class AuthUtils {
  private static config: AuthConfig = {
    // 用户行为统计专用API密钥（从环境变量获取）
    apiKey: import.meta.env.VITE_STATS_API_KEY || '',
    appId: import.meta.env.VITE_APP_ID || 'wanjiguanjia-desktop-v1.0.0',
    appSecret: import.meta.env.VITE_APP_SECRET || '',
    enableSignature: import.meta.env.VITE_ENABLE_SIGNATURE !== 'false'
  }

  private static signatureSecret = import.meta.env.VITE_SIGNATURE_SECRET || ''

  /**
   * 设置JWT令牌
   */
  static setJwtToken(token: string): void {
    this.config.jwtToken = token
  }

  /**
   * 获取JWT令牌
   */
  static getJwtToken(): string | undefined {
    return this.config.jwtToken
  }

  /**
   * 生成请求签名
   */
  static generateRequestSignature(
    method: string,
    path: string,
    body: string = '',
    timestamp?: number,
    nonce?: string
  ): RequestSignature {
    const ts = timestamp || Math.floor(Date.now() / 1000)
    const n = nonce || this.generateNonce()

    // 构建签名字符串
    const signatureString = [
      method.toUpperCase(),
      path,
      body,
      ts.toString(),
      n,
      this.signatureSecret
    ].join('|')

    // 生成 HMAC-SHA256 签名
    const signature = CryptoJS.HmacSHA256(signatureString, this.signatureSecret).toString()

    return {
      signature,
      timestamp: ts,
      nonce: n
    }
  }

  /**
   * 生成随机nonce
   */
  static generateNonce(): string {
    return CryptoJS.lib.WordArray.random(16).toString()
  }

  /**
   * 获取认证请求头
   */
  static getAuthHeaders(
    method: string,
    path: string,
    body?: string
  ): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-API-Key': this.config.apiKey,
      'User-Agent': `WanjiGuanjia/1.0.0 (Tauri; Desktop)`
    }

    // 添加JWT令牌
    if (this.config.jwtToken) {
      headers['Authorization'] = `Bearer ${this.config.jwtToken}`
    }

    // 添加请求签名（如果启用）
    if (this.config.enableSignature) {
      const signatureInfo = this.generateRequestSignature(method, path, body || '')
      headers['X-Request-Signature'] = signatureInfo.signature
      headers['X-Request-Timestamp'] = signatureInfo.timestamp.toString()
      headers['X-Request-Nonce'] = signatureInfo.nonce
    }

    return headers
  }

  /**
   * 创建认证的fetch请求
   */
  static async authenticatedFetch(
    url: string,
    options: RequestInit = {}
  ): Promise<Response> {
    const urlObj = new URL(url)
    const path = urlObj.pathname + urlObj.search
    const method = options.method || 'GET'
    const body = options.body ? String(options.body) : undefined

    const authHeaders = this.getAuthHeaders(method, path, body)

    const requestOptions: RequestInit = {
      ...options,
      headers: {
        ...authHeaders,
        ...options.headers
      }
    }

    return fetch(url, requestOptions)
  }

  /**
   * 向认证服务请求 JWT 令牌并缓存
   */
  static async requestJwtToken(userDeviceFingerprint?: string): Promise<string> {
    try {
      const response = await fetch('/api/auth/jwt-token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.apiKey
        },
        body: JSON.stringify({
          appId: this.config.appId,
          appSecret: this.config.appSecret,
          userDeviceFingerprint
        })
      })

      if (!response.ok) {
        throw new Error('Failed to get JWT token')
      }

      const data = await response.json()
      const token = data.token

      this.setJwtToken(token)
      return token
    } catch (error) {
      logService.error('Error requesting JWT token:', 'authUtils', error)
      throw error
    }
  }

  /**
   * 初始化认证（获取JWT令牌）
   */
  static async initializeAuth(userDeviceFingerprint?: string): Promise<void> {
    try {
      await this.requestJwtToken(userDeviceFingerprint)
      logService.debug(' 用户行为统计API认证初始化成功', 'authUtils')
    } catch (error) {
      logService.error(' 用户行为统计API认证初始化失败:', 'authUtils', error)
      // 在认证失败的情况下，可以选择禁用某些功能或使用降级方案
    }
  }

  /**
   * 检查认证状态
   */
  static isAuthenticated(): boolean {
    return !!this.config.jwtToken
  }

  /**
   * 清除认证信息
   */
  static clearAuth(): void {
    this.config.jwtToken = undefined
  }

  /**
   * 提供实例式API以兼容现有调用方（如 `AuthUtils.getInstance().initialize()`）
   */
  static getInstance(): AuthUtilsInstance {
    return {
      initialize: async (userDeviceFingerprint?: string) => {
        await AuthUtils.initializeAuth(userDeviceFingerprint)
      },
      getValidToken: async () => {
        const existing = AuthUtils.getJwtToken()
        if (existing) return existing
        try {
          const token = await AuthUtils.requestJwtToken()
          return token
        } catch {
          return undefined
        }
      },
      refreshToken: async () => {
        await AuthUtils.requestJwtToken()
      }
    }
  }
}

export default AuthUtils
