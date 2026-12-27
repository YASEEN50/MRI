// Folders whose files must never be reachable by a public URL.
const SENSITIVE_KEY = /^\/*(license|credential|dataflow|selfie|id-doc|id|facility-docs|medical-records|chat)\//

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key)
}
