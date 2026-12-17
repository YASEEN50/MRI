// src/app/sitemap.ts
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
    url: `${baseUrl}${route.path || '/'}`,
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
        url: `${baseUrl}/doctors/${doc.id}`,
        lastModified: doc.updatedAt,
        changeFrequency: 'weekly',
        priority: 0.8,
      })
    }

    for (const fac of facilities) {
      entries.push({
        url: `${baseUrl}/facilities/${fac.id}`,
        lastModified: fac.updatedAt,
        changeFrequency: 'weekly',
        priority: 0.8,
      })
    }

    for (const pub of publications) {
      entries.push({
        url: `${baseUrl}/publications/${pub.id}`,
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
