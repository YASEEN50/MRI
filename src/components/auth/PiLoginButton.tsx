'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { signInWithPiNetwork, clearExplicitLogout } from '@/lib/pi/pi-auth-client'

interface PiLoginButtonProps {
  callbackUrl?: string
  onSuccess?: () => void
  onError?: (error: string) => void
  compact?: boolean
  disabled?: boolean
}

export default function PiLoginButton({
  callbackUrl = '/',
  onSuccess,
  onError,
  compact = false,
  disabled = false,
}: PiLoginButtonProps) {
  const router = useRouter()
  const t = useTranslations('auth')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  async function handlePiLogin() {
    setIsLoading(true)
    setError('')

    const result = await signInWithPiNetwork(callbackUrl)

    setIsLoading(false)

    if (!result.ok) {
      const errMsg = result.error ?? t('loginFailed')
      setError(errMsg)
      onError?.(errMsg)
      return
    }

    if (result.redirectPath) return

    clearExplicitLogout()
    onSuccess?.()
    router.push(callbackUrl)
    router.refresh()
  }

  if (compact) {
    return (
      <div>
        <button
          type="button"
          onClick={handlePiLogin}
          disabled={isLoading || disabled}
          className="w-full flex items-center justify-center gap-2 bg-[#6B21A8]/30 hover:bg-[#6B21A8]/40 border border-[#a855f7]/30 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-2.5 px-4 rounded-xl transition-all text-sm"
        >
          {isLoading ? t('piVerifyingCompact') : 'π Pi Network'}
        </button>
        {error && <p className="pi-auth-error">{error}</p>}
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={handlePiLogin}
        disabled={isLoading || disabled}
        className="pi-auth-btn pi-auth-btn-pi"
      >
        {isLoading ? (
          <>
            <span className="pi-auth-spinner" /> {t('piVerifying')}
          </>
        ) : (
          <>{t('piSignInBtn')}</>
        )}
      </button>
      {error && <p className="pi-auth-error">{error}</p>}
    </div>
  )
}
