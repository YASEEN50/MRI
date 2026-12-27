// Move sensitive files from the public R2 bucket to the private one.
// node --env-file=.env scripts/migrate-private-storage.mjs            (dry run)
// node --env-file=.env scripts/migrate-private-storage.mjs --apply    (copy + update DB)
// node --env-file=.env scripts/migrate-private-storage.mjs --delete-public (remove public copies)
// Run --delete-public only after the app works with the copies. Safe to re-run.
import { PrismaClient } from '@prisma/client'
import {
  S3Client,
  ListObjectsV2Command,
  CopyObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'

const apply = process.argv.includes('--apply')
const deletePublic = process.argv.includes('--delete-public')
const need = (name) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing ${name}`)
  return value
}
const publicBucket = need('R2_BUCKET_NAME')
const privateBucket = need('R2_PRIVATE_BUCKET_NAME')
const publicUrl = need('R2_PUBLIC_URL').replace(/\/$/, '')
if (publicBucket === privateBucket) throw new Error('The two buckets must be different')

const s3 = new S3Client({
  region: 'auto',
  endpoint:
    process.env.R2_ENDPOINT?.trim() ||
    `https://${need('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: need('R2_ACCESS_KEY_ID'),
    secretAccessKey: need('R2_SECRET_ACCESS_KEY'),
  },
})
const prisma = new PrismaClient()

const PREFIXES = [
  'license', 'credential', 'dataflow', 'selfie', 'id-doc', 'id',
  'facility-docs', 'medical-records', 'chat',
]
const apiUrl = (key) => `/api/files/${key.split('/').map(encodeURIComponent).join('/')}`
const keyFromUrl = (url) =>
  url?.startsWith(`${publicUrl}/`)
    ? decodeURIComponent(url.slice(publicUrl.length + 1))
    : null

async function sizeOf(bucket, key) {
  try {
    return (await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })))
      .ContentLength
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404) return null
    throw err
  }
}

/** Copy and verify. Returns false when the source does not exist anywhere. */
async function copy(from, to) {
  const source = await sizeOf(publicBucket, from)
  if (source === null) return (await sizeOf(privateBucket, to)) !== null
  if ((await sizeOf(privateBucket, to)) === source) return true
  await s3.send(
    new CopyObjectCommand({
      Bucket: privateBucket,
      Key: to,
      CopySource: `${publicBucket}/${from.split('/').map(encodeURIComponent).join('/')}`,
    }),
  )
  if ((await sizeOf(privateBucket, to)) !== source) {
    throw new Error(`Copy check failed: ${from}`)
  }
  return true
}

async function move(from, to) {
  if (deletePublic) {
    const source = await sizeOf(publicBucket, from)
    if (source === null) return true
    if ((await sizeOf(privateBucket, to)) !== source) {
      console.log('keep (no verified copy):', from)
      return false
    }
    await s3.send(new DeleteObjectCommand({ Bucket: publicBucket, Key: from }))
    console.log('deleted public:', from)
    return true
  }
  console.log(apply ? 'copy:' : 'would copy:', from, from === to ? '' : `-> ${to}`)
  return apply ? copy(from, to) : true
}

// [model, field, folder for files that were uploaded under avatars/]
const COLUMNS = [
  ['doctorProfile', 'licenseImageUrl', 'license'],
  ['doctorCredential', 'documentUrl', 'credential'],
  ['doctorCertificate', 'imageUrl', 'credential'],
  ['doctorVerification', 'selfieImageUrl', 'selfie'],
  ['doctorVerification', 'idImageUrl', 'id-doc'],
  ['facilityProfile', 'licenseDocUrl', 'facility-docs'],
  ['facilityProfile', 'ownershipDocUrl', 'facility-docs'],
  ['chatMessage', 'fileUrl', 'chat'],
]

let failures = 0

// Never delete while the database still points at a public copy.
if (deletePublic) {
  for (const [model, field] of COLUMNS) {
    const rows = await prisma[model].findMany({
      where: { [field]: { startsWith: `${publicUrl}/` } },
      select: { [field]: true },
    })
    const pending = rows.filter((row) => {
      const key = keyFromUrl(row[field])
      return key && (key.startsWith('avatars/') || PREFIXES.includes(key.split('/')[0]))
    })
    if (pending.length) {
      console.error(
        `${model}.${field}: ${pending.length} link(s) not migrated. Run --apply first.`,
      )
      process.exit(1)
    }
  }
}

// 1) Database links (also catches ID photos the old route put in avatars/).
for (const [model, field, folder] of COLUMNS) {
  const rows = await prisma[model].findMany({
    where: { [field]: { startsWith: `${publicUrl}/` } },
    select: { id: true, [field]: true },
  })
  for (const row of rows) {
    const from = keyFromUrl(row[field])
    if (!from) continue
    const inAvatars = from.startsWith('avatars/')
    if (!inAvatars && !PREFIXES.includes(from.split('/')[0])) continue
    const to = inAvatars ? `${folder}/${from.slice('avatars/'.length)}` : from
    if (!(await move(from, to))) {
      failures++
      console.log('MISSING:', model, row.id, from)
      continue
    }
    if (apply && !deletePublic) {
      await prisma[model].update({
        where: { id: row.id },
        data: { [field]: apiUrl(to) },
      })
    }
  }
}

// 2) ID photos whose links were already rewritten: remove the avatars/ copy.
if (deletePublic) {
  for (const [model, field, folder] of COLUMNS.filter(
    (c) => c[0] === 'doctorVerification',
  )) {
    const rows = await prisma[model].findMany({
      where: { [field]: { startsWith: `/api/files/${folder}/` } },
      select: { [field]: true },
    })
    for (const row of rows) {
      const name = row[field].split('/').pop()
      await move(`avatars/${name}`, `${folder}/${name}`)
    }
  }
}

// 3) Every object in the sensitive folders.
for (const prefix of PREFIXES) {
  let token
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: publicBucket,
        Prefix: `${prefix}/`,
        ContinuationToken: token,
      }),
    )
    for (const object of page.Contents ?? []) {
      if (!(await move(object.Key, object.Key))) failures++
    }
    token = page.NextContinuationToken
  } while (token)
}

await prisma.$disconnect()
console.log(failures ? `Done with ${failures} problem(s).` : 'Done.')
process.exitCode = failures ? 1 : 0
