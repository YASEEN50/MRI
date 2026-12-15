import { NextRequest } from 'next/server'
import { ok, serverError } from '@/lib/api-response'
import { getAllCountries } from '@/lib/geo/countries-cities'

export async function GET(req: NextRequest) {
  try {
    const locale = req.nextUrl.searchParams.get('locale') ?? 'ar'
    return ok(getAllCountries(locale))
  } catch (err) {
    console.error('[GET /api/geo/countries]', err)
    return serverError()
  }
}
