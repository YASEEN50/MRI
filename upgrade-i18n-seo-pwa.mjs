#!/usr/bin/env node
/**
 * upgrade-i18n-seo-pwa.mjs
 *
 * Unifies dynamic RTL/LTR direction (`dir={dir}`), `Navbar locale={locale}`,
 * dynamic `dateLocale`, 8-locale i18n on core system/entry pages, and SEO/PWA setup:
 * 1. Adds 8-locale translations (`commonErrors`, `verifyEmail`, `doctorVerify`) across ar/en/fr/es/de/tr/ru/zh.
 * 2. Localizes & adapts `not-found.tsx`, `error.tsx`, `global-error.tsx`, `verify-email/page.tsx`, `doctor/verify/page.tsx`.
 * 3. Replaces all remaining hardcoded `dir="rtl"`, `locale="ar"`, and `'ar-SA'` dates across `src/app/**` and `src/components/**`.
 * 4. Adds dynamic `src/app/sitemap.ts` + `src/app/robots.ts` (replacing static `public/robots.txt`), updates `public/site.webmanifest` and `src/app/layout.tsx` metadata.
 */

import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.MRI_TARGET_DIR
  ? path.resolve(process.env.MRI_TARGET_DIR)
  : process.cwd()

const stats = {
  created: 0,
  updated: 0,
  skipped: 0,
  warnings: [],
}

function resolveFile(relPath) {
  return path.join(ROOT, relPath)
}

function readNormalized(relPath) {
  const full = resolveFile(relPath)
  if (!fs.existsSync(full)) return null
  const raw = fs.readFileSync(full, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  return { full, raw, norm: raw.replace(/\r\n/g, '\n'), eol }
}

function writeNormalized(full, normContent, eol) {
  fs.mkdirSync(path.dirname(full), { recursive: true })
  const out = eol === '\r\n' ? normContent.replace(/\n/g, '\r\n') : normContent
  fs.writeFileSync(full, out, 'utf8')
}

function writeIfChanged(relPath, content) {
  const existing = readNormalized(relPath)
  const norm = content.replace(/\r\n/g, '\n')
  if (!existing) {
    writeNormalized(resolveFile(relPath), norm, '\n')
    stats.created++
    return
  }
  if (existing.norm === norm) {
    stats.skipped++
    return
  }
  writeNormalized(existing.full, norm, existing.eol)
  stats.updated++
}

function removeIfExists(relPath) {
  const full = resolveFile(relPath)
  if (!fs.existsSync(full)) {
    stats.skipped++
    return
  }
  fs.unlinkSync(full)
  stats.updated++
}

function replaceExact(relPath, alreadyApplied, target, replacement) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing file: ${relPath}`)
    return
  }
  if (alreadyApplied(file.norm)) {
    stats.skipped++
    return
  }
  const tNorm = target.replace(/\r\n/g, '\n')
  const rNorm = replacement.replace(/\r\n/g, '\n')
  if (!file.norm.includes(tNorm)) {
    stats.warnings.push(`Target block not found in ${relPath}`)
    return
  }
  const updated = file.norm.replace(tNorm, rNorm)
  if (updated === file.norm) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, updated, file.eol)
  stats.updated++
}

function replaceAllExact(relPath, alreadyApplied, pairs) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing file: ${relPath}`)
    return
  }
  if (alreadyApplied(file.norm)) {
    stats.skipped++
    return
  }
  let updated = file.norm
  for (const [target, replacement] of pairs) {
    const tNorm = target.replace(/\r\n/g, '\n')
    const rNorm = replacement.replace(/\r\n/g, '\n')
    if (!updated.includes(tNorm)) {
      stats.warnings.push(`Target block not found in ${relPath}: ${tNorm.slice(0, 60)}`)
      return
    }
    updated = updated.replace(tNorm, rNorm)
  }
  if (updated === file.norm) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, updated, file.eol)
  stats.updated++
}

function mergeLocaleJson(relPath, mutateFn) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing locale file: ${relPath}`)
    return
  }
  let data
  try {
    data = JSON.parse(file.norm)
  } catch (err) {
    stats.warnings.push(`Invalid JSON in ${relPath}: ${err.message}`)
    return
  }
  const before = JSON.stringify(data, null, 2) + '\n'
  mutateFn(data)
  const after = JSON.stringify(data, null, 2) + '\n'
  if (before === after) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, after, file.eol)
  stats.updated++
}

// -----------------------------------------------------------------------------
// 1. 8-Locale Translations (commonErrors, verifyEmail, doctorVerify)
// -----------------------------------------------------------------------------
const TRANSLATIONS = {
  ar: {
    commonErrors: {
      notFound: {
        title: 'الصفحة غير موجودة',
        description: 'الصفحة التي تبحث عنها غير موجودة أو تم نقلها.',
        backHome: 'العودة للرئيسية',
      },
      errorPage: {
        title: 'حدث خطأ غير متوقع',
        description: 'نعتذر عن هذا الخطأ. يمكنك المحاولة مرة أخرى أو العودة للرئيسية.',
        retry: 'إعادة المحاولة',
        backHome: 'الرئيسية',
      },
    },
    verifyEmail: {
      successTitle: 'تم تأكيد بريدك الإلكتروني!',
      successSubtitle: 'يمكنك الآن تسجيل الدخول والاستمتاع بكامل خدمات المنصة.',
      loginBtn: 'تسجيل الدخول',
      failedTitle: 'فشل التحقق',
      invalidError: 'رابط التحقق غير صحيح أو منتهي الصلاحية.',
      expiredError: 'انتهت صلاحية رابط التحقق. يرجى طلب رابط جديد.',
      serverError: 'حدث خطأ في الخادم. يرجى المحاولة لاحقاً.',
      defaultError: 'حدث خطأ غير متوقع.',
      checkTitle: 'تحقق من بريدك الإلكتروني',
      checkSubtitle: 'تم إرسال رابط التأكيد إلى بريدك الإلكتروني.',
      checkSpam: 'إذا لم يصلك البريد، تحقق من مجلد الرسائل غير المرغوب فيها (Spam).',
    },
    doctorVerify: {
      redirecting: 'جاري التحويل إلى صفحة التوثيق...',
    },
  },
  en: {
    commonErrors: {
      notFound: {
        title: 'Page Not Found',
        description: 'The page you are looking for does not exist or has been moved.',
        backHome: 'Back to Home',
      },
      errorPage: {
        title: 'Something went wrong',
        description: 'Sorry for the inconvenience. You can try again or return to the homepage.',
        retry: 'Try Again',
        backHome: 'Home',
      },
    },
    verifyEmail: {
      successTitle: 'Email Verified!',
      successSubtitle: 'You can now sign in and enjoy all platform services.',
      loginBtn: 'Sign In',
      failedTitle: 'Verification Failed',
      invalidError: 'The verification link is invalid or has expired.',
      expiredError: 'The verification link has expired. Please request a new one.',
      serverError: 'A server error occurred. Please try again later.',
      defaultError: 'An unexpected error occurred.',
      checkTitle: 'Check Your Email',
      checkSubtitle: 'A confirmation link has been sent to your email address.',
      checkSpam: 'If you do not see the email, please check your spam folder.',
    },
    doctorVerify: {
      redirecting: 'Redirecting to verification...',
    },
  },
  fr: {
    commonErrors: {
      notFound: {
        title: 'Page introuvable',
        description: "La page que vous recherchez n'existe pas ou a été déplacée.",
        backHome: "Retour à l'accueil",
      },
      errorPage: {
        title: 'Une erreur est survenue',
        description: 'Nous sommes désolés pour ce désagrément. Vous pouvez réessayer ou revenir à l’accueil.',
        retry: 'Réessayer',
        backHome: 'Accueil',
      },
    },
    verifyEmail: {
      successTitle: 'E-mail vérifié !',
      successSubtitle: 'Vous pouvez maintenant vous connecter et profiter de tous les services.',
      loginBtn: 'Se connecter',
      failedTitle: 'Échec de la vérification',
      invalidError: 'Le lien de vérification est invalide ou expiré.',
      expiredError: 'Le lien de vérification a expiré. Veuillez en demander un nouveau.',
      serverError: 'Erreur serveur. Veuillez réessayer plus tard.',
      defaultError: 'Une erreur inattendue est survenue.',
      checkTitle: 'Vérifiez votre e-mail',
      checkSubtitle: 'Un lien de confirmation a été envoyé à votre adresse e-mail.',
      checkSpam: 'Si vous ne trouvez pas l’e-mail, vérifiez votre dossier spam.',
    },
    doctorVerify: {
      redirecting: 'Redirection vers la vérification...',
    },
  },
  es: {
    commonErrors: {
      notFound: {
        title: 'Página no encontrada',
        description: 'La página que buscas no existe o ha sido movida.',
        backHome: 'Volver al inicio',
      },
      errorPage: {
        title: 'Ocurrió un error inesperado',
        description: 'Disculpa las molestias. Puedes intentarlo de nuevo o volver al inicio.',
        retry: 'Reintentar',
        backHome: 'Inicio',
      },
    },
    verifyEmail: {
      successTitle: '¡Correo verificado!',
      successSubtitle: 'Ahora puedes iniciar sesión y disfrutar de todos los servicios.',
      loginBtn: 'Iniciar sesión',
      failedTitle: 'Error de verificación',
      invalidError: 'El enlace de verificación no es válido o ha caducado.',
      expiredError: 'El enlace de verificación ha caducado. Solicita uno nuevo.',
      serverError: 'Error del servidor. Inténtalo más tarde.',
      defaultError: 'Ocurrió un error inesperado.',
      checkTitle: 'Revisa tu correo',
      checkSubtitle: 'Se ha enviado un enlace de confirmación a tu correo electrónico.',
      checkSpam: 'Si no ves el correo, revisa tu carpeta de spam.',
    },
    doctorVerify: {
      redirecting: 'Redirigiendo a verificación...',
    },
  },
  de: {
    commonErrors: {
      notFound: {
        title: 'Seite nicht gefunden',
        description: 'Die gesuchte Seite existiert nicht oder wurde verschoben.',
        backHome: 'Zur Startseite',
      },
      errorPage: {
        title: 'Etwas ist schiefgelaufen',
        description: 'Entschuldigung für die Unannehmlichkeiten. Versuchen Sie es erneut oder kehren Sie zur Startseite zurück.',
        retry: 'Erneut versuchen',
        backHome: 'Startseite',
      },
    },
    verifyEmail: {
      successTitle: 'E-Mail bestätigt!',
      successSubtitle: 'Sie können sich jetzt anmelden und alle Plattformdienste nutzen.',
      loginBtn: 'Anmelden',
      failedTitle: 'Verifizierung fehlgeschlagen',
      invalidError: 'Der Bestätigungslink ist ungültig oder abgelaufen.',
      expiredError: 'Der Bestätigungslink ist abgelaufen. Bitte fordern Sie einen neuen an.',
      serverError: 'Serverfehler. Bitte versuchen Sie es später erneut.',
      defaultError: 'Ein unerwarteter Fehler ist aufgetreten.',
      checkTitle: 'Prüfen Sie Ihre E-Mails',
      checkSubtitle: 'Ein Bestätigungslink wurde an Ihre E-Mail-Adresse gesendet.',
      checkSpam: 'Falls keine E-Mail ankommt, prüfen Sie bitte Ihren Spam-Ordner.',
    },
    doctorVerify: {
      redirecting: 'Weiterleitung zur Verifizierung...',
    },
  },
  tr: {
    commonErrors: {
      notFound: {
        title: 'Sayfa Bulunamadı',
        description: 'Aradığınız sayfa mevcut değil veya taşınmış.',
        backHome: 'Ana Sayfaya Dön',
      },
      errorPage: {
        title: 'Beklenmeyen Bir Hata Oluştu',
        description: 'Rahatsızlık için özür dileriz. Tekrar deneyebilir veya ana sayfaya dönebilirsiniz.',
        retry: 'Tekrar Dene',
        backHome: 'Ana Sayfa',
      },
    },
    verifyEmail: {
      successTitle: 'E-posta Doğrulandı!',
      successSubtitle: 'Artık giriş yapabilir ve tüm platform hizmetlerinden yararlanabilirsiniz.',
      loginBtn: 'Giriş Yap',
      failedTitle: 'Doğrulama Başarısız',
      invalidError: 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.',
      expiredError: 'Doğrulama bağlantısının süresi doldu. Lütfen yeni bir bağlantı isteyin.',
      serverError: 'Sunucu hatası oluştu. Lütfen daha sonra tekrar deneyin.',
      defaultError: 'Beklenmeyen bir hata oluştu.',
      checkTitle: 'E-postanızı Kontrol Edin',
      checkSubtitle: 'E-posta adresinize bir onay bağlantısı gönderildi.',
      checkSpam: 'E-postayı göremiyorsanız spam klasörünü kontrol edin.',
    },
    doctorVerify: {
      redirecting: 'Doğrulama sayfasına yönlendiriliyor...',
    },
  },
  ru: {
    commonErrors: {
      notFound: {
        title: 'Страница не найдена',
        description: 'Запрашиваемая страница не существует или была перемещена.',
        backHome: 'На главную',
      },
      errorPage: {
        title: 'Произошла ошибка',
        description: 'Приносим извинения за неудобства. Попробуйте ещё раз или вернитесь на главную.',
        retry: 'Повторить',
        backHome: 'Главная',
      },
    },
    verifyEmail: {
      successTitle: 'Эл. почта подтверждена!',
      successSubtitle: 'Теперь вы можете войти и пользоваться всеми возможностями платформы.',
      loginBtn: 'Войти',
      failedTitle: 'Ошибка подтверждения',
      invalidError: 'Ссылка подтверждения недействительна или устарела.',
      expiredError: 'Срок действия ссылки истёк. Запросите новую ссылку.',
      serverError: 'Ошибка сервера. Пожалуйста, попробуйте позже.',
      defaultError: 'Произошла непредвиденная ошибка.',
      checkTitle: 'Проверьте вашу почту',
      checkSubtitle: 'Ссылка для подтверждения отправлена на ваш адрес эл. почты.',
      checkSpam: 'Если письма нет во входящих, проверьте папку «Спам».',
    },
    doctorVerify: {
      redirecting: 'Переход к подтверждению...',
    },
  },
  zh: {
    commonErrors: {
      notFound: {
        title: '页面未找到',
        description: '您访问的页面不存在或已被移动。',
        backHome: '返回首页',
      },
      errorPage: {
        title: '发生意外错误',
        description: '抱歉给您带来不便，请重试或返回首页。',
        retry: '重试',
        backHome: '首页',
      },
    },
    verifyEmail: {
      successTitle: '邮箱验证成功！',
      successSubtitle: '您现在可以登录并使用平台全部服务。',
      loginBtn: '登录',
      failedTitle: '验证失败',
      invalidError: '验证链接无效或已过期。',
      expiredError: '验证链接已过期，请重新申请。',
      serverError: '服务器错误，请稍后再试。',
      defaultError: '发生未知错误。',
      checkTitle: '请查收您的邮箱',
      checkSubtitle: '确认链接已发送至您的电子邮箱。',
      checkSpam: '若未收到邮件，请检查垃圾邮件文件夹。',
    },
    doctorVerify: {
      redirecting: '正在跳转至认证页面...',
    },
  },
}

for (const [loc, pack] of Object.entries(TRANSLATIONS)) {
  mergeLocaleJson(`src/messages/${loc}.json`, (json) => {
    json.commonErrors = { ...(json.commonErrors ?? {}), ...pack.commonErrors }
    json.verifyEmail = { ...(json.verifyEmail ?? {}), ...pack.verifyEmail }
    json.doctorVerify = { ...(json.doctorVerify ?? {}), ...pack.doctorVerify }
  })
}

// -----------------------------------------------------------------------------
// 2. Core System & Entry Pages (8-locale + dynamic dir)
// -----------------------------------------------------------------------------
writeIfChanged(
  'src/app/not-found.tsx',
  `// src/app/not-found.tsx
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { getLocaleMeta } from '@/i18n/locales'

export default async function NotFound() {
  const locale = await getLocale()
  const { dir } = getLocaleMeta(locale)
  const t = await getTranslations('commonErrors.notFound')

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4" dir={dir}>
      <div className="text-center max-w-md">
        <div className="text-8xl font-bold text-white/5 mb-2" style={{ fontSize: '120px' }}>404</div>
        <h1 className="text-2xl font-bold text-white mb-2">{t('title')}</h1>
        <p className="text-slate-400 mb-6 text-sm">{t('description')}</p>
        <Link
          href="/"
          className="inline-block px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white rounded-xl text-sm font-semibold transition-all"
        >
          {t('backHome')}
        </Link>
      </div>
    </div>
  )
}
`,
)

writeIfChanged(
  'src/app/error.tsx',
  `'use client'
// src/app/error.tsx
import { useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  const { dir } = useAppLocale()
  const t = useTranslations('commonErrors.errorPage')

  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4" dir={dir}>
      <div className="text-center max-w-md">
        <div className="text-6xl mb-4">⚠️</div>
        <h1 className="text-2xl font-bold text-white mb-2">{t('title')}</h1>
        <p className="text-slate-400 mb-6 text-sm">{t('description')}</p>
        <div className="flex gap-3 justify-center">
          <button
            onClick={reset}
            className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl text-sm font-medium transition-all"
          >
            {t('retry')}
          </button>
          <Link
            href="/"
            className="px-5 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm font-medium transition-all"
          >
            {t('backHome')}
          </Link>
        </div>
        {process.env.NODE_ENV === 'development' && (
          <p className="mt-4 text-xs text-red-400 font-mono">{error.message}</p>
        )}
      </div>
    </div>
  )
}
`,
)

writeIfChanged(
  'src/app/global-error.tsx',
  `'use client'

import { useEffect, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import NextError from 'next/error'
import { getLocaleMeta, LOCALE_STORAGE_KEY } from '@/i18n/locales'

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string }
}) {
  const [meta, setMeta] = useState(() => getLocaleMeta('ar'))

  useEffect(() => {
    Sentry.captureException(error)
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY)
      const cookieMatch = document.cookie.match(/(?:^|; )(?:NEXT_LOCALE|mri_locale)=([^;]+)/)
      const raw = saved || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : navigator.language)
      setMeta(getLocaleMeta(raw))
    } catch {
      /* fallback to default locale */
    }
  }, [error])

  return (
    <html lang={meta.code} dir={meta.dir}>
      <body>
        <NextError statusCode={0} />
      </body>
    </html>
  )
}
`,
)

writeIfChanged(
  'src/app/verify-email/page.tsx',
  `'use client'
// src/app/verify-email/page.tsx
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

function VerifyEmailContent() {
  const params = useSearchParams()
  const { dir } = useAppLocale()
  const t = useTranslations('verifyEmail')
  const success = params.get('success') === 'true'
  const error = params.get('error')

  if (success) {
    return (
      <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center px-4" dir={dir}>
        <div className="text-center max-w-md">
          <div className="text-6xl mb-4">✅</div>
          <h1 className="text-2xl font-bold text-white mb-2">{t('successTitle')}</h1>
          <p className="text-slate-400 mb-6 text-sm">{t('successSubtitle')}</p>
          <Link
            href="/login"
            className="inline-block px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 text-white rounded-xl font-semibold text-sm transition-all hover:from-emerald-400 hover:to-teal-500"
          >
            {t('loginBtn')}
          </Link>
        </div>
      </div>
    )
  }

  const errorMessages: Record<string, string> = {
    invalid: t('invalidError'),
    expired: t('expiredError'),
    server: t('serverError'),
  }

  return (
    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center px-4" dir={dir}>
      <div className="text-center max-w-md">
        {error ? (
          <>
            <div className="text-6xl mb-4">❌</div>
            <h1 className="text-2xl font-bold text-white mb-2">{t('failedTitle')}</h1>
            <p className="text-slate-400 mb-6 text-sm">{errorMessages[error] ?? t('defaultError')}</p>
            <div className="flex gap-3 justify-center">
              <Link
                href="/login"
                className="px-5 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all"
              >
                {t('loginBtn')}
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="text-6xl mb-4">📧</div>
            <h1 className="text-2xl font-bold text-white mb-2">{t('checkTitle')}</h1>
            <p className="text-slate-400 mb-2 text-sm">{t('checkSubtitle')}</p>
            <p className="text-slate-500 text-xs">{t('checkSpam')}</p>
          </>
        )}
      </div>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center">
          <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  )
}
`,
)

writeIfChanged(
  'src/app/doctor/verify/page.tsx',
  `'use client'
// src/app/doctor/verify/page.tsx
// إعادة توجيه إلى الملف الشخصي — رفع الوثائق في الشريط الجانبي

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

export default function DoctorVerifyPage() {
  const router = useRouter()
  const { dir } = useAppLocale()
  const t = useTranslations('doctorVerify')

  useEffect(() => {
    router.replace('/profile')
  }, [router])

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 px-4" dir={dir}>
      <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
      <p className="text-sm text-slate-400">{t('redirecting')}</p>
    </div>
  )
}
`,
)

// -----------------------------------------------------------------------------
// 3. Remaining Pages: dir={dir}, Navbar locale={locale}, dynamic dateLocale
// -----------------------------------------------------------------------------

replaceAllExact(
  'src/app/advertise/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import PiPaymentConsent from '@/components/payments/PiPaymentConsent'",
      "import PiPaymentConsent from '@/components/payments/PiPaymentConsent'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function AdvertisePage() {\n  const { data: session, status } = useSession()",
      "export default function AdvertisePage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-background" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-background" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/appointments/[id]/rating/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import ReviewForm from '@/components/reviews/ReviewForm'",
      "import ReviewForm from '@/components/reviews/ReviewForm'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function AppointmentRatingPage() {\n  const { data: session, status } = useSession()",
      "export default function AppointmentRatingPage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/appointments/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />') && !s.includes("'ar-SA'"),
  [
    [
      "import Link from 'next/link'",
      "import Link from 'next/link'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function AppointmentsPage() {\n  const { data: session, status } = useSession()",
      "export default function AppointmentsPage() {\n  const { data: session, status } = useSession()\n  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
    [
      "new Date(apt.scheduledAt).toLocaleDateString('ar-SA', {",
      "new Date(apt.scheduledAt).toLocaleDateString(dateLocale, {",
    ],
    [
      "new Date(apt.scheduledAt).toLocaleTimeString('ar-SA', {",
      "new Date(apt.scheduledAt).toLocaleTimeString(dateLocale, {",
    ],
  ],
)

replaceAllExact(
  'src/app/consult-now/[id]/rating/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import ReviewForm from '@/components/reviews/ReviewForm'",
      "import ReviewForm from '@/components/reviews/ReviewForm'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function InstantConsultRatingPage() {\n  const { data: session, status } = useSession()",
      "export default function InstantConsultRatingPage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/consult-now/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import Navbar from '@/components/common/Navbar'",
      "import Navbar from '@/components/common/Navbar'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function ConsultNowPage() {\n  const { data: session, status } = useSession()",
      "export default function ConsultNowPage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/doctor/pending/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import Link from 'next/link'",
      "import Link from 'next/link'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DoctorPendingPage() {\n  const { data: session, status } = useSession()",
      "export default function DoctorPendingPage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen" style={{background:'#080c14'}} dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen" style={{background:'#080c14'}} dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/doctors-map/DoctorsMapPageClient.tsx',
  (s) => s.includes('getLocaleMeta') && s.includes('dir={dir}'),
  [
    [
      "import Navbar from '@/components/common/Navbar'",
      "import Navbar from '@/components/common/Navbar'\nimport { getLocaleMeta } from '@/i18n/locales'",
    ],
    [
      "export default function DoctorsMapPageClient({ locale }: Props) {\n  return (\n    <div className=\"min-h-screen bg-slate-950\" dir=\"rtl\">",
      "export default function DoctorsMapPageClient({ locale }: Props) {\n  const { dir } = getLocaleMeta(locale)\n  return (\n    <div className=\"min-h-screen bg-slate-950\" dir={dir}>",
    ],
  ],
)

replaceAllExact(
  'src/app/doctors/[id]/page.tsx',
  (s) => s.includes('getLocaleMeta') && s.includes('dir={dir}') && !s.includes("'ar-SA'"),
  [
    [
      "import { getLocale } from 'next-intl/server'",
      "import { getLocale } from 'next-intl/server'\nimport { getLocaleMeta } from '@/i18n/locales'",
    ],
    [
      "  const locale  = await getLocale() as 'ar' | 'en'",
      "  const rawLocale = await getLocale()\n  const { code: locale, dir, dateLocale } = getLocaleMeta(rawLocale)",
    ],
    [
      '    <div className="min-h-screen bg-background flex flex-col" dir="rtl">',
      '    <div className="min-h-screen bg-background flex flex-col" dir={dir}>',
    ],
    [
      "new Date(p.publishedAt).toLocaleDateString('ar-SA')",
      "new Date(p.publishedAt).toLocaleDateString(dateLocale)",
    ],
    [
      "{new Date(r.createdAt).toLocaleDateString('ar-SA')}",
      "{new Date(r.createdAt).toLocaleDateString(dateLocale)}",
    ],
  ],
)

replaceAllExact(
  'src/app/doctors/[id]/reviews/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />') && !s.includes("'ar-SA'"),
  [
    [
      "import StarRating from '@/components/reviews/StarRating'",
      "import StarRating from '@/components/reviews/StarRating'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DoctorReviewsPage() {\n  const params = useParams()",
      "export default function DoctorReviewsPage() {\n  const params = useParams()\n  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
    [
      "new Date(r.createdAt).toLocaleDateString('ar-SA', {",
      "new Date(r.createdAt).toLocaleDateString(dateLocale, {",
    ],
  ],
)

replaceAllExact(
  'src/app/facility/verify/page.tsx',
  (s) => s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      `    <div className="min-h-screen bg-background" dir="rtl">\n\n      <Navbar locale="ar" />`,
      `    <div className="min-h-screen bg-background" dir={dir}>\n\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/onboarding/client/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}'),
  [
    [
      "import AppBackBar from '@/components/common/AppBackBar'",
      "import AppBackBar from '@/components/common/AppBackBar'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function ClientOnboardingPage() {\n  const router = useRouter()",
      "export default function ClientOnboardingPage() {\n  const router = useRouter()\n  const { dir } = useAppLocale()",
    ],
    [
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir="rtl">',
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir={dir}>',
    ],
  ],
)

replaceAllExact(
  'src/app/onboarding/doctor/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}'),
  [
    [
      "import AppBackBar from '@/components/common/AppBackBar'",
      "import AppBackBar from '@/components/common/AppBackBar'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DoctorOnboardingPage() {\n  const router  = useRouter()",
      "export default function DoctorOnboardingPage() {\n  const router  = useRouter()\n  const { dir } = useAppLocale()",
    ],
    [
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir="rtl">',
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir={dir}>',
    ],
  ],
)

replaceAllExact(
  'src/app/onboarding/facility/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}'),
  [
    [
      "import AppBackBar from '@/components/common/AppBackBar'",
      "import AppBackBar from '@/components/common/AppBackBar'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function FacilityOnboardingPage() {\n  const router = useRouter()",
      "export default function FacilityOnboardingPage() {\n  const router = useRouter()\n  const { dir } = useAppLocale()",
    ],
    [
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir="rtl">',
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir={dir}>',
    ],
  ],
)

replaceAllExact(
  'src/app/owner/risk-config/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import Link            from 'next/link'",
      "import Link            from 'next/link'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function RiskConfigPage() {\n  const { data: session, status } = useSession()",
      "export default function RiskConfigPage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen" style={{ background: '#080c14' }} dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen" style={{ background: '#080c14' }} dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/profile/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import { CountryCitySelect } from '@/components/geo/CountryCitySelect'",
      "import { CountryCitySelect } from '@/components/geo/CountryCitySelect'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function ProfilePage() {\n  const { data: session, status } = useSession()",
      "export default function ProfilePage() {\n  const { data: session, status } = useSession()\n  const { locale, dir } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/publications/[id]/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />') && !s.includes("'ar-SA'"),
  [
    [
      "import Link from 'next/link'",
      "import Link from 'next/link'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function PublicationDetailPage() {\n  const params = useParams()",
      "export default function PublicationDetailPage() {\n  const params = useParams()\n  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
    [
      "<span>{new Date(pub.publishedAt).toLocaleDateString('ar-SA')}</span>",
      "<span>{new Date(pub.publishedAt).toLocaleDateString(dateLocale)}</span>",
    ],
  ],
)

replaceAllExact(
  'src/app/publications/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && s.includes('<Navbar locale={locale} />'),
  [
    [
      "import Navbar from '@/components/common/Navbar'",
      "import Navbar from '@/components/common/Navbar'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function PublicationsPage() {\n  const [pubs,    setPubs]    = useState<Pub[]>([])",
      "export default function PublicationsPage() {\n  const { locale, dir } = useAppLocale()\n  const [pubs,    setPubs]    = useState<Pub[]>([])",
    ],
    [
      `  return (\n    <div className="min-h-screen bg-slate-950" dir="rtl">\n      <Navbar locale="ar" />`,
      `  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>\n      <Navbar locale={locale} />`,
    ],
  ],
)

replaceAllExact(
  'src/app/select-role/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}'),
  [
    [
      "import { useSession } from 'next-auth/react'",
      "import { useSession } from 'next-auth/react'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function SelectRolePage() {\n  const router = useRouter()",
      "export default function SelectRolePage() {\n  const router = useRouter()\n  const { dir } = useAppLocale()",
    ],
    [
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir="rtl">',
      '    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir={dir}>',
    ],
  ],
)

replaceAllExact(
  'src/app/admin/facilities/[id]/verify/page.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "  const { locale, dir } = useAppLocale()",
      "  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      "facility.licenseExpiryDate ? new Date(facility.licenseExpiryDate).toLocaleDateString('ar-SA') : '—'",
      "facility.licenseExpiryDate ? new Date(facility.licenseExpiryDate).toLocaleDateString(dateLocale) : '—'",
    ],
  ],
)

replaceAllExact(
  'src/app/admin/intelligence/page.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "  const { locale, dir } = useAppLocale()",
      "  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      "new Date(dev.lastSeenAt).toLocaleDateString('ar-SA')",
      "new Date(dev.lastSeenAt).toLocaleDateString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/app/dashboard/doctor/premio/page.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'",
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "  const tp = useTranslations('premio')",
      "  const { dateLocale } = useAppLocale()\n  const tp = useTranslations('premio')",
    ],
    [
      "new Date(activePremio.expiryDate).toLocaleDateString('ar-SA')",
      "new Date(activePremio.expiryDate).toLocaleDateString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/app/dashboard/doctor/publications/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && !s.includes("'ar-SA'"),
  [
    [
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'",
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DoctorPublicationsPage() {\n  const { data: session, status } = useSession()",
      "export default function DoctorPublicationsPage() {\n  const { data: session, status } = useSession()\n  const { dir, dateLocale } = useAppLocale()",
    ],
    [
      "<span>{new Date(pub.createdAt).toLocaleDateString('ar-SA')}</span>",
      "<span>{new Date(pub.createdAt).toLocaleDateString(dateLocale)}</span>",
    ],
    [
      '<div className="bg-slate-900 border border-white/[0.08] rounded-2xl p-6 w-full max-w-2xl" dir="rtl">',
      '<div className="bg-slate-900 border border-white/[0.08] rounded-2xl p-6 w-full max-w-2xl" dir={dir}>',
    ],
  ],
)

replaceAllExact(
  'src/app/dashboard/doctor/transactions/page.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'",
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DoctorTransactionsPage() {\n  const { status } = useSession()",
      "export default function DoctorTransactionsPage() {\n  const { status } = useSession()\n  const { dateLocale } = useAppLocale()",
    ],
    [
      "{new Date(tx.createdAt).toLocaleString('ar-SA')}",
      "{new Date(tx.createdAt).toLocaleString(dateLocale)}",
    ],
  ],
)

replaceAllExact(
  'src/app/dashboard/doctor/withdrawals/page.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'",
      "import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DoctorWithdrawalsPage() {\n  const { status } = useSession()",
      "export default function DoctorWithdrawalsPage() {\n  const { status } = useSession()\n  const { dateLocale } = useAppLocale()",
    ],
    [
      "{new Date(r.createdAt).toLocaleString('ar-SA')}",
      "{new Date(r.createdAt).toLocaleString(dateLocale)}",
    ],
  ],
)

replaceExact(
  'src/app/dashboard/facility/on-call/page.tsx',
  (s) => !s.includes("'ar-SA'"),
  "return `${s.toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' })} → ${e.toLocaleString('ar-SA', { timeStyle: 'short' })}`",
  "return `${s.toLocaleString(dateLocale, { dateStyle: 'short', timeStyle: 'short' })} → ${e.toLocaleString(dateLocale, { timeStyle: 'short' })}`",
)

replaceAllExact(
  'src/app/dashboard/support/[id]/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && !s.includes("'ar-SA'"),
  [
    [
      "import DashboardShell from '@/components/dashboard/DashboardShell'",
      "import DashboardShell from '@/components/dashboard/DashboardShell'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function SupportTicketPage() {\n  const { session, isLoading, isAuthenticated } = useRequireAuth()",
      "export default function SupportTicketPage() {\n  const { session, isLoading, isAuthenticated } = useRequireAuth()\n  const { dir, dateLocale } = useAppLocale()",
    ],
    [
      '<div className="max-w-2xl mx-auto px-4 py-8" dir="rtl">',
      '<div className="max-w-2xl mx-auto px-4 py-8" dir={dir}>',
    ],
    [
      "{new Date(m.createdAt).toLocaleString('ar-SA')}",
      "{new Date(m.createdAt).toLocaleString(dateLocale)}",
    ],
  ],
)

replaceAllExact(
  'src/app/dashboard/support/page.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && !s.includes("'ar-SA'"),
  [
    [
      "import DashboardShell from '@/components/dashboard/DashboardShell'",
      "import DashboardShell from '@/components/dashboard/DashboardShell'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function SupportPage() {\n  const { session, isLoading, isAuthenticated } = useRequireAuth()",
      "export default function SupportPage() {\n  const { session, isLoading, isAuthenticated } = useRequireAuth()\n  const { dir, dateLocale } = useAppLocale()",
    ],
    [
      '<div className="max-w-5xl mx-auto px-4 py-8" dir="rtl">',
      '<div className="max-w-5xl mx-auto px-4 py-8" dir={dir}>',
    ],
    [
      "new Date(t.createdAt).toLocaleDateString('ar-SA', {",
      "new Date(t.createdAt).toLocaleDateString(dateLocale, {",
    ],
  ],
)

// -----------------------------------------------------------------------------
// 4. Shared Components (dir={dir} & dateLocale)
// -----------------------------------------------------------------------------
replaceAllExact(
  'src/components/NotificationBell.tsx',
  (s) => s.includes('useAppLocale') && !s.includes("'ar-SA'"),
  [
    [
      "import { PI_PUSH_POLL_VISIBLE_MS } from '@/lib/notifications/push-config'",
      "import { PI_PUSH_POLL_VISIBLE_MS } from '@/lib/notifications/push-config'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function NotificationBell() {\n  const { data: session } = useSession()",
      "export default function NotificationBell() {\n  const { data: session } = useSession()\n  const { dateLocale } = useAppLocale()",
    ],
    [
      "new Date(n.createdAt).toLocaleDateString('ar-SA')",
      "new Date(n.createdAt).toLocaleDateString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/components/admin/ModerationPanel.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "  const { locale, dir } = useAppLocale()",
      "  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      "new Date(r.createdAt).toLocaleDateString('ar-SA')",
      "new Date(r.createdAt).toLocaleDateString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/components/admin/PatientRefundsPanel.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "  const { locale, dir } = useAppLocale()",
      "  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      "new Date(r.createdAt).toLocaleString('ar-SA')",
      "new Date(r.createdAt).toLocaleString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/components/admin/WithdrawalsPanel.tsx',
  (s) => !s.includes("'ar-SA'") && s.includes('dateLocale'),
  [
    [
      "  const { locale, dir } = useAppLocale()",
      "  const { locale, dir, dateLocale } = useAppLocale()",
    ],
    [
      "new Date(r.createdAt).toLocaleString('ar-SA')",
      "new Date(r.createdAt).toLocaleString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/components/common/SearchBar.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}'),
  [
    [
      "import { cn } from '@/lib/cn'",
      "import { cn } from '@/lib/cn'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function SearchBar({ variant = 'default' }: SearchBarProps) {\n  const t = useTranslations('home')",
      "export default function SearchBar({ variant = 'default' }: SearchBarProps) {\n  const t = useTranslations('home')\n  const { dir } = useAppLocale()",
    ],
    [
      '          dir="rtl"',
      '          dir={dir}',
    ],
  ],
)

replaceAllExact(
  'src/components/doctor/PatientRecordsModal.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && !s.includes("'ar-SA'"),
  [
    [
      "import PrescriptionSheetModal, {",
      "import { useAppLocale } from '@/hooks/useAppLocale'\nimport PrescriptionSheetModal, {",
    ],
    [
      "  chatRoomId,\n}: Props) {\n  const [loading, setLoading] = useState(false)",
      "  chatRoomId,\n}: Props) {\n  const { dir, dateLocale } = useAppLocale()\n  const [loading, setLoading] = useState(false)",
    ],
    [
      '          dir="rtl"',
      '          dir={dir}',
    ],
    [
      "new Date(rec.createdAt).toLocaleDateString('ar-SA')",
      "new Date(rec.createdAt).toLocaleDateString(dateLocale)",
    ],
  ],
)

replaceAllExact(
  'src/components/home/PublicationFeedCard.tsx',
  (s) => s.includes('getLocaleMeta') && !s.includes("'ar-SA'"),
  [
    [
      "import type { HomePublication } from '@/lib/home/get-home-publications'",
      "import type { HomePublication } from '@/lib/home/get-home-publications'\nimport { getLocaleMeta } from '@/i18n/locales'",
    ],
    [
      "export default function PublicationFeedCard({ pub, locale, compact }: PublicationFeedCardProps) {",
      "export default function PublicationFeedCard({ pub, locale, compact }: PublicationFeedCardProps) {\n  const { dateLocale } = getLocaleMeta(locale)",
    ],
    [
      "new Date(pub.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-SA' : 'en-US', {",
      "new Date(pub.publishedAt).toLocaleDateString(dateLocale, {",
    ],
  ],
)

replaceAllExact(
  'src/components/medical-records/PrescriptionSheetModal.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}') && !s.includes("'ar-SA'"),
  [
    [
      "import QRCode from 'qrcode'",
      "import QRCode from 'qrcode'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function PrescriptionSheetModal({ record, onClose }: Props) {\n  const [copied, setCopied] = useState(false)",
      "export default function PrescriptionSheetModal({ record, onClose }: Props) {\n  const { dir, dateLocale } = useAppLocale()\n  const [copied, setCopied] = useState(false)",
    ],
    [
      '          dir="rtl"',
      '          dir={dir}',
    ],
    [
      "new Date(rx.issuedAt || record.createdAt).toLocaleDateString('ar-SA', {",
      "new Date(rx.issuedAt || record.createdAt).toLocaleDateString(dateLocale, {",
    ],
  ],
)

replaceAllExact(
  'src/components/payments/DepositCalculator.tsx',
  (s) => s.includes('useAppLocale') && !s.includes('dir="rtl"'),
  [
    [
      "'use client'\n// src/components/payments/DepositCalculator.tsx",
      "'use client'\n// src/components/payments/DepositCalculator.tsx\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "export default function DepositCalculator({ fee, paymentPolicy, depositPercentage = 30, isDepositPaid = false }: Props) {\n  const depositAmount = fee * (depositPercentage / 100)",
      "export default function DepositCalculator({ fee, paymentPolicy, depositPercentage = 30, isDepositPaid = false }: Props) {\n  const { dir } = useAppLocale()\n  const depositAmount = fee * (depositPercentage / 100)",
    ],
    [
      '  if (paymentPolicy === \'PAY_ON_SERVICE\') return (\n    <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4" dir="rtl">',
      '  if (paymentPolicy === \'PAY_ON_SERVICE\') return (\n    <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4" dir={dir}>',
    ],
    [
      '  if (paymentPolicy === \'PAY_BEFORE_BOOKING\') return (\n    <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4" dir="rtl">',
      '  if (paymentPolicy === \'PAY_BEFORE_BOOKING\') return (\n    <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4" dir={dir}>',
    ],
    [
      '  return (\n    <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4" dir="rtl">',
      '  return (\n    <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4" dir={dir}>',
    ],
  ],
)

replaceAllExact(
  'src/components/payments/PaymentForm.tsx',
  (s) => s.includes('useAppLocale') && s.includes('dir={dir}'),
  [
    [
      "import PiPaymentConsent from '@/components/payments/PiPaymentConsent'",
      "import PiPaymentConsent from '@/components/payments/PiPaymentConsent'\nimport { useAppLocale } from '@/hooks/useAppLocale'",
    ],
    [
      "  const router = useRouter()",
      "  const router = useRouter()\n  const { dir } = useAppLocale()",
    ],
    [
      '    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5" dir="rtl">',
      '    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5" dir={dir}>',
    ],
  ],
)

// -----------------------------------------------------------------------------
// 5. SEO & PWA: sitemap.ts, robots.ts (replacing public/robots.txt), site.webmanifest, layout.tsx
// -----------------------------------------------------------------------------
writeIfChanged(
  'src/lib/seo/base-url.ts',
  `// src/lib/seo/base-url.ts
export function resolveAppBaseUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXTAUTH_URL,
    process.env.VERCEL_URL ? \`https://\${process.env.VERCEL_URL}\` : undefined,
  ]

  for (const raw of candidates) {
    const trimmed = raw?.trim()
    if (!trimmed) continue
    const withProtocol = /^https?:\\/\\//i.test(trimmed) ? trimmed : \`https://\${trimmed}\`
    try {
      const parsed = new URL(withProtocol)
      return parsed.origin
    } catch {
      continue
    }
  }

  return 'http://localhost:3000'
}
`,
)

writeIfChanged(
  'src/app/sitemap.ts',
  `// src/app/sitemap.ts
import type { MetadataRoute } from 'next'
import { ApprovalStatus, PublicationStatus, Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { activePremioWhere } from '@/lib/premio/active-premio'
import { resolveAppBaseUrl } from '@/lib/seo/base-url'

export const dynamic = 'force-dynamic'

const STATIC_PUBLIC_ROUTES: Array<{
  path: string
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency']
  priority: number
}> = [
  { path: '', changeFrequency: 'daily', priority: 1.0 },
  { path: '/doctors', changeFrequency: 'daily', priority: 0.9 },
  { path: '/facilities', changeFrequency: 'daily', priority: 0.9 },
  { path: '/publications', changeFrequency: 'daily', priority: 0.85 },
  { path: '/consult-now', changeFrequency: 'daily', priority: 0.8 },
  { path: '/doctors-map', changeFrequency: 'weekly', priority: 0.75 },
  { path: '/advertise', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/about', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/contact', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveAppBaseUrl()
  const now = new Date()

  const entries: MetadataRoute.Sitemap = STATIC_PUBLIC_ROUTES.map((route) => ({
    url: \`\${baseUrl}\${route.path || '/'}\`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }))

  try {
    const [doctors, facilities, publications] = await Promise.all([
      prisma.doctorProfile.findMany({
        where: {
          approvalStatus: ApprovalStatus.APPROVED,
          deletedAt: null,
          user: {
            isActive: true,
            role: { not: Role.OWNER },
            premios: { some: activePremioWhere() },
          },
        },
        select: { id: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 500,
      }),
      prisma.facilityProfile.findMany({
        where: {
          approvalStatus: ApprovalStatus.APPROVED,
          deletedAt: null,
          user: {
            isActive: true,
            role: { not: Role.OWNER },
          },
        },
        select: { id: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 500,
      }),
      prisma.publication.findMany({
        where: {
          status: PublicationStatus.PUBLISHED,
          deletedAt: null,
          doctor: {
            deletedAt: null,
            user: {
              isActive: true,
              role: { not: Role.OWNER },
            },
          },
        },
        select: { id: true, updatedAt: true, publishedAt: true },
        orderBy: { publishedAt: 'desc' },
        take: 500,
      }),
    ])

    for (const doc of doctors) {
      entries.push({
        url: \`\${baseUrl}/doctors/\${doc.id}\`,
        lastModified: doc.updatedAt,
        changeFrequency: 'weekly',
        priority: 0.8,
      })
    }

    for (const fac of facilities) {
      entries.push({
        url: \`\${baseUrl}/facilities/\${fac.id}\`,
        lastModified: fac.updatedAt,
        changeFrequency: 'weekly',
        priority: 0.8,
      })
    }

    for (const pub of publications) {
      entries.push({
        url: \`\${baseUrl}/publications/\${pub.id}\`,
        lastModified: pub.updatedAt ?? pub.publishedAt ?? now,
        changeFrequency: 'weekly',
        priority: 0.7,
      })
    }
  } catch {
    // Allow build or offline checks to succeed with static public routes
  }

  return entries
}
`,
)

writeIfChanged(
  'src/app/robots.ts',
  `// src/app/robots.ts
import type { MetadataRoute } from 'next'
import { resolveAppBaseUrl } from '@/lib/seo/base-url'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveAppBaseUrl()

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/dashboard/',
          '/owner/',
          '/admin/',
          '/onboarding/',
          '/profile',
          '/select-role',
          '/doctor/',
          '/facility/',
          '/appointments/',
          '/verify-email',
          '/reset-password',
        ],
      },
    ],
    sitemap: \`\${baseUrl}/sitemap.xml\`,
  }
}
`,
)

removeIfExists('public/robots.txt')

writeIfChanged(
  'public/site.webmanifest',
  `{
  "name": "MRI — Medical Platform",
  "short_name": "MRI",
  "description": "منصة MRI الطبية الموثوقة تربط المرضى بالأطباء والمنشآت المعتمدة عبر Pi Network",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "orientation": "portrait-primary",
  "background_color": "#0a0f1e",
  "theme_color": "#10b981",
  "icons": [
    {
      "src": "/favicon.svg",
      "sizes": "any",
      "type": "image/svg+xml",
      "purpose": "any maskable"
    }
  ]
}
`,
)

replaceAllExact(
  'src/app/layout.tsx',
  (s) => s.includes('resolveAppBaseUrl') && s.includes("manifest: '/site.webmanifest'"),
  [
    [
      "import { PI_BROWSER_REDIRECT_SCRIPT } from '@/lib/pi/pi-browser-redirect-script'",
      "import { PI_BROWSER_REDIRECT_SCRIPT } from '@/lib/pi/pi-browser-redirect-script'\nimport { resolveAppBaseUrl } from '@/lib/seo/base-url'",
    ],
    [
      `export const metadata: Metadata = {
  title: { default: 'MRI', template: '%s | MRI' },
  description: 'MRI — منصة طبية موثوقة تربط المرضى بالأطباء والمنشآت المعتمدة',
}`,
      `export const metadata: Metadata = {
  metadataBase: new URL(resolveAppBaseUrl()),
  title: { default: 'MRI', template: '%s | MRI' },
  description: 'MRI — منصة طبية موثوقة تربط المرضى بالأطباء والمنشآت المعتمدة',
  manifest: '/site.webmanifest',
  icons: {
    icon: '/favicon.svg',
    apple: '/favicon.svg',
  },
  openGraph: {
    type: 'website',
    siteName: 'MRI',
    title: 'MRI — Medical Platform',
    description: 'MRI — منصة طبية موثوقة تربط المرضى بالأطباء والمنشآت المعتمدة',
  },
  twitter: {
    card: 'summary',
    title: 'MRI — Medical Platform',
    description: 'MRI — منصة طبية موثوقة تربط المرضى بالأطباء والمنشآت المعتمدة',
  },
}`,
    ],
  ],
)

console.log(JSON.stringify(stats))
if (stats.warnings.length > 0) {
  process.exitCode = 1
}
