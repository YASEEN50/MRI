import { describe, expect, it, vi } from 'vitest'
import { createStorageAccessRequester } from './storage-access'

describe('storage access guard', () => {
  it('never prompts without an explicit sign-in click', async () => {
    const request = vi.fn(async () => {})
    const doc = { hasStorageAccess: vi.fn(async () => false), requestStorageAccess: request }
    const ask = createStorageAccessRequester()
    await ask(doc, false)
    await ask(doc, false)
    expect(request).not.toHaveBeenCalled()
  })

  it('does not prompt when access is already granted', async () => {
    const request = vi.fn(async () => {})
    const doc = { hasStorageAccess: vi.fn(async () => true), requestStorageAccess: request }
    await createStorageAccessRequester()(doc, true)
    expect(request).not.toHaveBeenCalled()
  })

  it('prompts at most once per page load on explicit sign-in', async () => {
    const request = vi.fn(async () => {})
    const doc = { hasStorageAccess: vi.fn(async () => false), requestStorageAccess: request }
    const ask = createStorageAccessRequester()
    await ask(doc, true)
    await ask(doc, true)
    expect(request).toHaveBeenCalledTimes(1)
  })
})
