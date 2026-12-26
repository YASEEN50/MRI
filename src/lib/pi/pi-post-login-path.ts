/**
 * Where to send the user after Pi sign-in.
 * One-tap signup: creating the account is enough — no forced profile
 * completion. Client details are asked at booking time only, and
 * doctor/facility verification gates live in middleware/dashboard.
 */
export function resolvePostLoginPath(session: {
  user?: {
    role?: string
    isProfileComplete?: boolean
  } | null
} | null | undefined): string {
  const user = session?.user
  if (!user) return '/pi-app.html'
  switch (user.role) {
    case 'OWNER':
      return '/owner'
    case 'CLIENT':
    case 'DOCTOR':
    case 'FACILITY':
    case 'ADMIN':
      return '/'
    default:
      return '/select-role'
  }
}
