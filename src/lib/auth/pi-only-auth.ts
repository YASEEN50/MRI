import { fail } from '@/lib/api-response'

/** MRI uses Pi Network as the sole sign-in and sign-up method. */
export const PI_ONLY_AUTH = true

export const PI_ONLY_AUTH_MESSAGE =
  'التسجيل وتسجيل الدخول متاحان فقط عبر Pi Network'

export function emailAuthDisabledResponse() {
  return fail(PI_ONLY_AUTH_MESSAGE, { code: 'EMAIL_AUTH_DISABLED', status: 403 })
}
