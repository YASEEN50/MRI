// src/lib/prisma.ts
// Prisma Client Singleton — بعد تشغيل `prisma generate` تختفي الـ (as any) casts
import { PrismaClient } from '@prisma/client'
import {
  dispatchWebPushForMany,
  dispatchWebPushForNotification,
} from '@/lib/notifications/web-push'

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient
  prismaExtended?: PrismaClient
}

const basePrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  })

function attachNotificationPush(client: PrismaClient): PrismaClient {
  return client.$extends({
    query: {
      notification: {
        async create({ args, query }) {
          const result = await query(args)
          const data = args.data as {
            userId?: string
            title?: string
            body?: string
            type?: string
            data?: unknown
          }
          const createdId =
            result && typeof result === 'object' && 'id' in result && typeof result.id === 'string'
              ? result.id
              : undefined

          if (data.userId && data.title && data.body && data.type) {
            void dispatchWebPushForNotification(client, {
              id: createdId,
              userId: data.userId,
              title: data.title,
              body: data.body,
              type: data.type,
              data: data.data,
            }).catch(() => undefined)
          }
          return result
        },
        async createMany({ args, query }) {
          const result = await query(args)
          if (result.count > 0 && args.data) {
            const rawRows = Array.isArray(args.data) ? args.data : [args.data]
            const rows: Array<{ userId: string; title: string; body: string; type: string; data?: unknown }> = []
            for (const r of rawRows) {
              if (
                r &&
                typeof r.userId === 'string' &&
                typeof r.title === 'string' &&
                typeof r.body === 'string' &&
                typeof r.type === 'string'
              ) {
                rows.push({
                  userId: r.userId,
                  title: r.title,
                  body: r.body,
                  type: r.type,
                  data: r.data,
                })
              }
            }
            if (rows.length > 0) {
              void dispatchWebPushForMany(client, rows).catch(() => undefined)
            }
          }
          return result
        },
      },
    },
  }) as unknown as PrismaClient
}

export const prisma =
  globalForPrisma.prismaExtended ?? attachNotificationPush(basePrisma)

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = basePrisma
  globalForPrisma.prismaExtended = prisma
}
