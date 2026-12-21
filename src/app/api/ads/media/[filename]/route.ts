import { readFile } from 'fs/promises'
import { join } from 'path'
import { NextRequest, NextResponse } from 'next/server'

const SAFE_FILENAME = /^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|mp4|webm)$/i

const MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params
  if (!SAFE_FILENAME.test(filename) || filename.includes('..')) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400 })
  }

  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  const contentType = MIME_MAP[ext] ?? 'application/octet-stream'

  try {
    const filePath = join(process.cwd(), '.local-storage', 'ads', filename)
    const buffer = await readFile(filePath)
    const total = buffer.byteLength
    const range = req.headers.get('range')

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0
        const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1
        if (start >= 0 && start <= end && end < total) {
          const chunk = buffer.subarray(start, end + 1)
          return new NextResponse(new Uint8Array(chunk), {
            status: 206,
            headers: {
              'Content-Type': contentType,
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(chunk.byteLength),
              'Cache-Control': 'public, max-age=86400',
            },
          })
        }
      }
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=86400',
      },
    })
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
}
