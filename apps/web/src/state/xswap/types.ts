// Public shapes of the x-swap API (xswap-router-worker `apps/api`, see docs/api.md and examples/web/src/api/types.ts).
// The repos never import each other; keep these in sync by hand.

/** Token address on the wire; the zero address is the chain's native token. */
export type XSwapTokenRef = string

/** `GET /v1/chains`: chains enabled in API config. */
export type XSwapChain = {
  chainId: number
  name: string
  nativeSymbol: string
  wrappedNative: string
  /** Block explorer base URL (e.g. `https://sepolia.etherscan.io`). Optional: older API versions omit it. */
  explorerUrl?: string
}

/** `GET /v1/tokens?chainId=`. `available` is per token, not per pair: two available tokens can still be `no_route`. */
export type XSwapToken = {
  chainId: number
  address: XSwapTokenRef
  symbol: string
  /**
   * Display name that tells apart tokens sharing a symbol on one chain (e.g. Stargate's test USDC next to Circle's).
   * Optional: older API versions omit it, and the UI then names the token by its symbol.
   */
  name?: string
  decimals: number
  class: string
  available: boolean
}

/** Every route class the API classifies a pair into. Each one is switched on or off in API config. */
type XSwapRouteClass =
  | 'local'
  | 'evm-native'
  | 'composite'
  | 'joc-same-family'
  | 'joc-cross-family'
  | 'joc-eth-stable-in'
  | 'joc-eth-stable-out'

/** A known route class, or one added to the API later; the UI treats every class other than `local` alike. */
// eslint-disable-next-line @typescript-eslint/ban-types -- `string & {}` keeps literal autocompletion
type XSwapRouteClassName = XSwapRouteClass | (string & {})

/**
 * `GET /v1/routes?tokenInChainId=&tokenIn=`: every token the input can reach, from structural checks only (no provider
 * call, no pricing). Listed means a path exists, not that a quote will succeed. A token reachable through more than
 * one route class may appear once per class.
 */
export type XSwapRouteDestination = {
  chainId: number
  address: XSwapTokenRef
  routeClass: XSwapRouteClassName
  /** false: only quote-only bridge edges reach the token (contracts not deployed yet). */
  executable: boolean
}

export type XSwapRoutesResponse = {
  tokenIn: { chainId: number; address: XSwapTokenRef }
  destinations: XSwapRouteDestination[]
}

type XSwapRouting = 'SWAP' | 'WRAP' | 'UNWRAP' | 'BRIDGE' | 'BRIDGE_SWAP'

export type XSwapTxKind = 'approve' | 'approve-reset' | 'permit2-approve' | 'deposit'

export type XSwapTx = {
  chainId: number
  kind: XSwapTxKind
  to: string
  data: string
  value: string
  gasLimit?: string
}

/** `EXACT_INPUT`: `amount` is the input to spend. `EXACT_OUTPUT`: `amount` is the output to receive exactly. */
type XSwapTradeType = 'EXACT_INPUT' | 'EXACT_OUTPUT'

type XSwapShape = 'bridge' | 'swap-bridge' | 'bridge-swap' | 'swap-bridge-swap' | 'swap'

/** Uniswap V4 pool identity: the pool is its key, not its pair and fee (one pair can have several pools). */
type XSwapV4PoolKey = {
  currency0: XSwapTokenRef
  currency1: XSwapTokenRef
  /** Pips (1e6 = 100%), or `0x800000` for a dynamic-fee pool. */
  fee: number
  tickSpacing: number
  /** Hook contract; the zero address for a hookless pool. */
  hooks: string
}

/**
 * `uniswap` is a mixed or unknown Uniswap route. A venue added to the API later shows by its name (see
 * `xswapVenueName`).
 */
// eslint-disable-next-line @typescript-eslint/ban-types -- `string & {}` keeps literal autocompletion
type XSwapVenue = 'uniswap-v4' | 'uniswap-v3' | 'uniswap-v2' | 'uniswap' | (string & {})

/** A swap leg. A V4 leg's token may be the zero address: V4 pools hold the native token, no wrap. */
export type XSwapSwapLeg = {
  type: 'swap'
  chainId: number
  tokenIn: string
  tokenOut: string
  amountIn: string
  expectedOut: string
  minOut: string
  venue: XSwapVenue
  path?: { tokens: string[]; fees?: number[] }
  /** The leg's pools: `uniswap-v4` legs and the Trading API's `uniswap` legs, which can mix V2/V3/V4 pools. */
  pools?: XSwapLegPool[]
  // V4 pool fields (`uniswap-v4` legs only), sent by an x-swap-api with V4 routing (x-swap-api#64). Optional: an older
  // API omits them, and a leg through several pools has them in `pools[]` only. See `state/xswap/v4.ts`.
  /** `keccak256(abi.encode(PoolKey))`; sent back on refresh and permit to pin the quoted pools. */
  poolId?: string
  poolKey?: XSwapV4PoolKey
  /** Pool key fee in pips, or `0x800000` for a dynamic-fee pool. */
  fee?: number
  /** Current LP fee in pips, read from `StateView.getSlot0` with the quote. Differs from `fee` for dynamic pools. */
  lpFee?: number
  tickSpacing?: number
  /** Hook contract; the zero address or unset for a hookless pool. */
  hooks?: string
  /** The backend's view of the hook. The UI checks `hooks` against its own allowlist instead. */
  hookStatus?: 'none' | 'allowlisted' | 'unlisted'
  hookName?: string
  /** EXACT_OUTPUT, first leg only: the most the leg may spend (`amountIn` is the quoted input). */
  amountInMax?: string
}

/** A pool of a swap leg (`pools[]`); only V4 pools carry the pool key fields and a hook. */
type XSwapLegPool = {
  protocol: 'v2' | 'v3' | 'v4'
  poolId?: string
  poolKey?: XSwapV4PoolKey
  fee?: number
  lpFee?: number
  tickSpacing?: number
  hooks?: string
  hookStatus?: 'none' | 'allowlisted' | 'unlisted'
  hookName?: string
}

/** One leg of a quoted route, in execution order. */
export type XSwapLeg =
  | XSwapSwapLeg
  | {
      type: 'bridge'
      provider: string
      tokenInChainId: number
      tokenOutChainId: number
      tokenIn: XSwapTokenRef
      tokenOut: XSwapTokenRef
      expectedOut: string
      minOut: string
      nativeFee: string
    }

/** Permit2 `PermitSingle` as `eth_signTypedData_v4` input. */
export type XSwapPermitTypedData = {
  domain: { name: string; chainId: number; verifyingContract: string }
  types: Record<string, { name: string; type: string }[]>
  primaryType: 'PermitSingle'
  message: {
    details: { token: string; amount: string; expiration: number; nonce: number }
    spender: string
    sigDeadline: string
  }
}

export type XSwapQuote = {
  quoteId: string
  provider: string
  routing: XSwapRouting
  routeClass: XSwapRouteClassName
  tokenIn: { chainId: number; address: XSwapTokenRef }
  tokenOut: { chainId: number; address: XSwapTokenRef }
  /** Who the output goes to: the request's `recipient`, else the swapper. Unset by an API older than #228. */
  recipient?: string
  /** The request's type. Unset by an API older than x-swap-api#63, which quotes EXACT_INPUT only. */
  type?: XSwapTradeType
  /** EXACT_INPUT: the input spent. EXACT_OUTPUT: the quoted input, what the swap is expected to pull. */
  inputAmount: string
  /** Expected output; EXACT_OUTPUT: the exact output. */
  outputAmount: string
  /** Output the swap enforces; EXACT_OUTPUT: the exact output. */
  minOutputAmount: string
  /** EXACT_OUTPUT only: the exact output the recipient gets (the request's `amount`). */
  amountOut?: string
  /**
   * EXACT_OUTPUT only: the most the swap may pull, `inputAmount` plus the slippage. The `value` of a native input (the
   * change is swept back in the same tx), the Permit2 approval and permit amount of an ERC-20 input.
   */
  amountInMax?: string
  priceImpactBps: number
  fees: { lp: string; relayer: string; gas: string; app: string }
  etaSec: number
  /** Unix ms. */
  expiresAt: number
  /** false: priced only (contracts not deployed on a chain yet, or see `unexecutableReason`), `txs` is empty. */
  executable: boolean
  /**
   * Why `executable` is false, when the route itself could be sent: `insufficient_balance`, the swapper holds less than
   * the input (x-swap-api#43). Unset for a route that is not live yet, and by an API older than that.
   */
  // eslint-disable-next-line @typescript-eslint/ban-types -- `string & {}` keeps literal autocompletion
  unexecutableReason?: 'insufficient_balance' | (string & {})
  fallbackToken?: string
  destSwap: boolean
  shape?: XSwapShape
  legs?: XSwapLeg[]
  txs: XSwapTx[]
  permit?: XSwapPermitTypedData
  score: number
}

type XSwapRejection = { provider: string; reason: string }

/** `POST /v1/quote` body. Amounts are base units as decimal strings. */
export type XSwapQuoteRequest = {
  tokenIn: XSwapTokenRef
  tokenInChainId: number
  tokenOut: XSwapTokenRef
  tokenOutChainId: number
  /** Base units of `tokenIn` for EXACT_INPUT, of `tokenOut` for EXACT_OUTPUT. */
  amount: string
  /**
   * Unset is EXACT_INPUT. EXACT_OUTPUT is quoted by the xswap source only, same-chain, over plain Uniswap V4 routes;
   * anything else answers `no_route` (x-swap-api#63).
   */
  type?: XSwapTradeType
  swapper: string
  /** Pays the output to another address; unset pays the swapper. Refunds always go to the swapper. */
  recipient?: string
  slippageBps?: number
}

/** `POST /v1/quote` response: candidates ranked best first. */
export type XSwapQuoteResponse = {
  requestId: string
  routeClass: XSwapRouteClassName
  best: XSwapQuote
  candidates: XSwapQuote[]
  rejected: XSwapRejection[]
}

/** Error envelope every API error is returned in. */
export type XSwapErrorBody = {
  code: string
  message?: string
  requestId?: string
  details?: Record<string, unknown>
}

/** Order lifecycle written by the tracker. `EXPIRED` is not terminal: a refund follows. */
const XSWAP_ORDER_STATUSES = [
  'SUBMITTED',
  'DEPOSITED',
  'FILLED',
  'FILLED_FALLBACK',
  'FAILED_ORIGIN',
  'EXPIRED',
  'REFUNDED',
] as const
export type XSwapOrderStatus = (typeof XSWAP_ORDER_STATUSES)[number]

export const XSWAP_TERMINAL_ORDER_STATUSES: ReadonlySet<XSwapOrderStatus> = new Set([
  'FILLED',
  'FILLED_FALLBACK',
  'FAILED_ORIGIN',
  'REFUNDED',
])

/** `POST /v1/orders`, `GET /v1/orders/:id`. */
export type XSwapOrder = {
  id: string
  quoteId: string
  provider: string
  routeClass: string
  swapper: string
  /** Who the output goes to; the swapper unless the quote named another. Unset by an API older than #228. */
  recipient?: string
  /** The quote request's type. Unset by an API older than x-swap-ui#142, whose orders are all EXACT_INPUT. */
  tradeType?: 'EXACT_INPUT' | 'EXACT_OUTPUT'
  /** EXACT_OUTPUT: `amount` is `amountInMax`, the most the swap may pull, not what it spent. Read it with `xswapOrderInput`. */
  tokenIn: { chainId: number; address: XSwapTokenRef; amount: string }
  tokenOut: { chainId: number; address: XSwapTokenRef }
  /** EXACT_OUTPUT only: the quoted input. */
  inputAmount?: string
  /** EXACT_OUTPUT only: the most the swap may pull (a native input's change is swept back in the same tx). */
  amountInMax?: string
  /** EXACT_OUTPUT only: what the origin tx spent, once it is mined and the tracker read it. */
  actualInputAmount?: string
  outputAmount: string
  minOutputAmount: string
  actualOutputAmount?: string
  fallbackToken?: string
  status: XSwapOrderStatus
  state: 'pending' | 'success' | 'failed' | 'refunded'
  /** Past its SLA; ops is alerted. */
  stuck: boolean
  verified: boolean
  depositId?: string
  originTxHash: string
  fillTxHash?: string
  refundTxHash?: string
  /** XGate / Stargate: LayerZero message id. */
  lzGuid?: string
  /** XGate / Stargate: destination lzCompose tx. */
  composeTxHash?: string
  fillDeadline: string | null
  createdAt: string
  updatedAt: string
}

/** `GET /v1/orders?wallet=&cursor=`. */
export type XSwapOrdersPage = { orders: XSwapOrder[]; nextCursor: string | null }
