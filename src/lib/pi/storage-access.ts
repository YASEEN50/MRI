/**
 * Storage Access API guard for the Pi iframe.
 *
 * iOS shows a cookie-permission prompt for every
 * document.requestStorageAccess() call that is not already granted, so it
 * must never run on page load, session reads, retries, or logout. It runs
 * at most once per page load, only from an explicit sign-in click, and
 * only when hasStorageAccess() says access is not already available.
 * Partitioned session cookies carry the session the rest of the time.
 */
export interface StorageAccessDocument {
  hasStorageAccess?: () => Promise<boolean>
  requestStorageAccess?: () => Promise<void>
}

export function createStorageAccessRequester() {
  let explicitRequest: Promise<void> | null = null

  return async function requestStorageAccessOnce(
    doc: StorageAccessDocument | undefined,
    explicit: boolean,
  ): Promise<void> {
    if (!explicit || !doc?.requestStorageAccess) return
    if (explicitRequest) return explicitRequest

    explicitRequest = (async () => {
      try {
        if (doc.hasStorageAccess && (await doc.hasStorageAccess())) return
        await Promise.race([
          doc.requestStorageAccess!(),
          new Promise<void>((resolve) => setTimeout(resolve, 800)),
        ])
      } catch {
        /* ignore: partitioned cookies may still carry the session */
      }
    })()
    return explicitRequest
  }
}
