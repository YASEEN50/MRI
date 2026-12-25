import { describe, expect, it } from 'vitest'
import { parseIncompletePayments } from './api-key-diagnostic'

describe('parseIncompletePayments', () => {
  it('exposes only network, app wallet and count', () => {
    const result = parseIncompletePayments({
      incomplete_server_payments: [
        { network: 'Pi Testnet', from_address: 'GABC', identifier: 'secret-ish', amount: 10 },
      ],
    })
    expect(result).toEqual({
      status: 'ok',
      network: 'Pi Testnet',
      appWalletAddress: 'GABC',
      incompleteCount: 1,
    })
  })

  it('reports empty list without inventing a network', () => {
    expect(parseIncompletePayments({ incomplete_server_payments: [] }).status).toBe(
      'no_incomplete_payments',
    )
  })

  it('reports malformed payloads as unavailable', () => {
    expect(parseIncompletePayments(null).status).toBe('unavailable')
    expect(parseIncompletePayments({}).status).toBe('unavailable')
  })
})
