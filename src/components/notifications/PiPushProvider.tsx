'use client'

import { useTranslations } from 'next-intl'
import { usePiPushNotifications } from '@/hooks/usePiPushNotifications'

/** Handles Web Push (background Service Worker) & Pi Browser foreground polling prompts */
export function PiPushProvider() {
  const t = useTranslations('notifications')
  const {
    inPi,
    permission,
    pushEnabled,
    webPushConfigured,
    busy,
    canPrompt,
    requestPermission,
    disablePush,
  } = usePiPushNotifications({ enablePolling: true })

  if ((!inPi && !webPushConfigured) || permission === 'unsupported' || permission === 'denied') {
    return null
  }

  if (canPrompt) {
    const title = inPi ? t('push_enable_title') : t('webPush.enableTitle')
    const body = inPi ? t('push_enable_body') : t('webPush.enableBody')
    const button = inPi ? t('push_enable_button') : t('webPush.enableButton')
    const dismiss = inPi ? t('push_dismiss') : t('webPush.dismiss')

    return (
      <div
        role="status"
        className="fixed bottom-20 left-4 right-4 z-[100] mx-auto max-w-md rounded-xl border border-teal-500/30 bg-slate-900/95 p-4 shadow-lg backdrop-blur md:bottom-4 sm:left-auto sm:right-4"
      >
        <p className="text-sm font-medium text-slate-100">{title}</p>
        <p className="mt-1 text-xs text-slate-400">{body}</p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void requestPermission()}
            className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-50"
          >
            {button}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={disablePush}
            className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 disabled:opacity-50"
          >
            {dismiss}
          </button>
        </div>
      </div>
    )
  }

  if (permission === 'granted' && pushEnabled) return null

  return null
}
