// MOCK: Uniswap V4 route legs as the backend is to send them once x-swap-ui#120 / #127 ship. The V4 leg fields
// (`poolId`, `poolKey`, `fee`, `lpFee`, `tickSpacing`, `hooks`, `hookStatus`, `hookName`) are not in x-swap-api main
// yet; these fixtures follow the contract agreed on those issues and the uniswap-v4-playground API (`api/src/quote.ts`,
// `web/src/api.ts`). Replace them with recorded API answers once the backend is merged.
//
// Pools and tokens are the JOC sandbox deployment (chain 1337) from the playground's `deployments/1337.json`.
import { XSwapSwapLeg } from 'state/xswap/types'
import { JOC_SANDBOX_CHAIN_ID, XSWAP_V4_DYNAMIC_FEE_FLAG } from 'state/xswap/v4'
import { zeroAddress } from 'viem'

export const MOCK_XTA = '0x1000000000000000000000000000000000000a0a'
export const MOCK_XTB = '0x1000000000000000000000000000000000000b0b'
/** The sandbox `DynamicFeeHook`, on the UI allowlist. */
export const MOCK_ALLOWLISTED_HOOK = '0x3e41952AB6e39F37E4966C8aC1e07D6A64861000'
/** A hook nobody reviewed. */
export const MOCK_UNLISTED_HOOK = '0x00000000000000000000000000000000deadc0c0'

const base = {
  type: 'swap',
  chainId: JOC_SANDBOX_CHAIN_ID,
  venue: 'uniswap-v4',
  amountIn: '1000000000000000000',
  expectedOut: '997000000000000000',
  minOut: '992015000000000000',
} as const

/** XTA → XTB on the hookless 0.3% / tick spacing 60 pool. */
export const MOCK_V4_HOOKLESS_LEG: XSwapSwapLeg = {
  ...base,
  tokenIn: MOCK_XTA,
  tokenOut: MOCK_XTB,
  poolId: '0x1111111111111111111111111111111111111111111111111111111111111111',
  fee: 3000,
  lpFee: 3000,
  tickSpacing: 60,
  hooks: zeroAddress,
  hookStatus: 'none',
}

/** Native JOC → XTA on a dynamic-fee pool with the allowlisted hook; only the `poolKey` carries the pool fields. */
export const MOCK_V4_DYNAMIC_LEG: XSwapSwapLeg = {
  ...base,
  tokenIn: zeroAddress,
  tokenOut: MOCK_XTA,
  poolId: '0x2222222222222222222222222222222222222222222222222222222222222222',
  poolKey: {
    currency0: zeroAddress,
    currency1: MOCK_XTA,
    fee: XSWAP_V4_DYNAMIC_FEE_FLAG,
    tickSpacing: 10,
    hooks: MOCK_ALLOWLISTED_HOOK,
  },
  lpFee: 12345,
  hookStatus: 'allowlisted',
  hookName: 'DynamicFeeHook',
}

/** XTA → XTB on the 0.25% / tick spacing 50 pool with a hook that is not on the allowlist. */
export const MOCK_V4_UNLISTED_HOOK_LEG: XSwapSwapLeg = {
  ...base,
  tokenIn: MOCK_XTA,
  tokenOut: MOCK_XTB,
  poolId: '0x3333333333333333333333333333333333333333333333333333333333333333',
  fee: 2500,
  lpFee: 2500,
  tickSpacing: 50,
  hooks: MOCK_UNLISTED_HOOK,
  hookStatus: 'unlisted',
  hookName: 'UnknownHook',
}

/**
 * Native JOC → exactly 1 XTA (EXACT_OUTPUT, x-swap-api#63) on the dynamic-fee pool: `amountIn` is the quoted input,
 * `amountInMax` the quoted input plus 0.5% slippage (rounded up), and the exact output is enforced (`minOut`).
 */
export const MOCK_V4_EXACT_OUT_LEG: XSwapSwapLeg = {
  ...MOCK_V4_DYNAMIC_LEG,
  amountIn: '1003009027081243731',
  amountInMax: '1008024072216649950',
  expectedOut: '1000000000000000000',
  minOut: '1000000000000000000',
}
