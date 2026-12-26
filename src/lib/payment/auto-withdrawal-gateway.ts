// Pi Platform + Pi blockchain calls used by the automatic withdrawal engine.
import * as StellarSdk from 'stellar-sdk'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { getPiNetworkApiKey } from '@/lib/pi/pi-api-key'
import { getPiWalletPrivateSeed, isAutoA2UConfigured } from '@/lib/pi/a2u-payout'

export interface A2UPayment {
  identifier: string
  user_uid?: string
  amount: number
  metadata?: Record<string, unknown> | null
  direction?: string
  network?: string
  from_address: string
  to_address: string
  transaction?: { txid?: string } | null
  status: { developer_completed?: boolean; cancelled?: boolean; user_cancelled?: boolean }
}

/** success/failed: recorded on chain. dead: can never be applied. unknown: may still land. */
export type ChainStatus = 'success' | 'failed' | 'dead' | 'unknown'

export interface PayoutGateway {
  findOpen(withdrawalId: string): Promise<A2UPayment | null>
  create(input: { uid: string; amount: number; memo: string; metadata: Record<string, unknown> }): Promise<string>
  get(paymentId: string): Promise<A2UPayment>
  sign(payment: A2UPayment): Promise<{ xdr: string; hash: string }>
  chainStatus(xdr: string, hash: string, network?: string): Promise<ChainStatus>
  submit(xdr: string, network?: string): Promise<void>
  complete(paymentId: string, txid: string): Promise<void>
  /** Hash of an already-sent transfer carrying this payment id as memo, if any. */
  findSentTx(payment: A2UPayment): Promise<string | null>
}

async function piApi<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.minepi.com/v2/payments/${path}`, {
    headers: { Authorization: `Key ${getPiNetworkApiKey()}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Pi request failed: ${res.status} ${await res.text().catch(() => '')}`)
  return (await res.json()) as T
}

const passphrase = (network?: string) => network ?? 'Pi Testnet'

function horizon(network?: string) {
  return new StellarSdk.Server(
    network === 'Pi Network' ? 'https://api.mainnet.minepi.com' : 'https://api.testnet.minepi.com',
  )
}

function keypair() {
  if (!isAutoA2UConfigured()) throw new Error('PI_WALLET_PRIVATE_SEED missing')
  return StellarSdk.Keypair.fromSecret(getPiWalletPrivateSeed()!)
}

export const piPayoutGateway: PayoutGateway = {
  async findOpen(withdrawalId) {
    const data = await piApi<{ incomplete_server_payments?: A2UPayment[] }>('incomplete_server_payments')
    return data.incomplete_server_payments?.find((p) => p.metadata?.withdrawalId === withdrawalId) ?? null
  },

  async create(input) {
    return (await piPaymentService.createA2UPayment(input)).paymentId
  },

  get: (paymentId) => piApi<A2UPayment>(encodeURIComponent(paymentId)),

  async sign(payment) {
    const key = keypair()
    if (payment.from_address !== key.publicKey()) {
      throw new Error('payment was created from a different app wallet')
    }
    const server = horizon(payment.network)
    const account = await server.loadAccount(key.publicKey())
    const fee = await server.fetchBaseFee()
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: String(fee),
      networkPassphrase: passphrase(payment.network),
    })
      .addOperation(StellarSdk.Operation.payment({
        destination: payment.to_address,
        asset: StellarSdk.Asset.native(),
        amount: payment.amount.toFixed(7),
      }))
      .addMemo(StellarSdk.Memo.text(payment.identifier))
      .setTimeout(180)
      .build()
    tx.sign(key)
    return { xdr: tx.toXDR(), hash: tx.hash().toString('hex') }
  },

  async chainStatus(xdr, hash, network) {
    const server = horizon(network)
    const tx = new StellarSdk.Transaction(xdr, passphrase(network))
    // Read the sequence first: if it has passed ours and the hash is still
    // absent afterwards, another transaction used it and ours can never apply.
    const account = await server.loadAccount(tx.source)
    try {
      const found = await server.transactions().transaction(hash).call()
      return found.successful ? 'success' : 'failed'
    } catch (err) {
      if ((err as { response?: { status?: number } }).response?.status !== 404) throw err
    }
    if (BigInt(account.sequenceNumber()) >= BigInt(tx.sequence)) return 'dead'
    const maxTime = Number(tx.timeBounds?.maxTime ?? 0)
    // One minute of margin past expiry for ledger close and indexing.
    if (maxTime > 0 && Date.now() / 1000 > maxTime + 60) return 'dead'
    return 'unknown'
  },

  async submit(xdr, network) {
    await horizon(network).submitTransaction(new StellarSdk.Transaction(xdr, passphrase(network)))
  },

  async complete(paymentId, txid) {
    await piPaymentService.completePayment(paymentId, txid)
  },

  async findSentTx(payment) {
    // A withdrawal started by hand under the old flow was sent from the app
    // wallet with the payment identifier as memo (the admin panel said so).
    // If that transfer already landed, completing with its hash is the
    // payout — signing a second one would pay twice.
    const server = horizon(payment.network)
    const page = await server
      .transactions()
      .forAccount(payment.from_address)
      .order('desc')
      .limit(50)
      .call()
    const sent = page.records.find(
      (r) => r.successful && r.memo_type === 'text' && r.memo === payment.identifier,
    )
    return sent?.hash ?? null
  },
}
