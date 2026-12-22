import { XSwapLeg, XSwapQuote, XSwapSwapLeg } from 'state/xswap/types'
import { zeroAddress } from 'viem'

/** Pool key `fee` that marks a V4 dynamic-fee pool; the hook sets the current fee (`lpFee`). */
export const XSWAP_V4_DYNAMIC_FEE_FLAG = 0x800000

/** Chain id of the JOC sandbox (`https://rpc-1.sandbox1.japanopenchain.org:8545/`), where V4 is deployed first. */
export const JOC_SANDBOX_CHAIN_ID = 1337

/**
 * Chains where the API quotes EXACT_OUTPUT: x-swap-api#63 answers it for xswap same-chain V4 routes only, and the
 * backend only routes V4 on the JOC sandbox. Any other chain rejects the request (an API without #63 answers 400) or
 * has no V4 route, so its output field stays read-only there.
 */
const XSWAP_EXACT_OUTPUT_CHAIN_IDS: readonly number[] = [JOC_SANDBOX_CHAIN_ID]

/** Whether the output amount can be typed (an EXACT_OUTPUT quote) on an x-swap API chain. */
export function isXSwapExactOutputChain(chainId: number | undefined): boolean {
  return chainId !== undefined && XSWAP_EXACT_OUTPUT_CHAIN_IDS.includes(chainId)
}

/** A V4 hook that passed a code review. `review` says what was checked. */
type XSwapV4Hook = { address: string; name: string; review: string }

/**
 * Reviewed V4 hooks per chain (x-swap-ui#112 decision: hookless pools plus an allowlist of reviewed hooks). A hook
 * runs arbitrary code in the swap and can make the V4Quoter quote differ from the fill, so any other hook is flagged.
 * A chain without an entry allows no hook. Keep in step with the backend allowlist (x-swap-ui#127) and the
 * playground's `deployments/1337.json` `hookAllowlist`.
 */
const XSWAP_V4_HOOK_ALLOWLIST: Readonly<Record<number, readonly XSwapV4Hook[]>> = {
  [JOC_SANDBOX_CHAIN_ID]: [
    {
      address: '0x3e41952AB6e39F37E4966C8aC1e07D6A64861000',
      name: 'DynamicFeeHook',
      review: 'afterInitialize only, sets the LP fee; no swap hooks, no return delta',
    },
  ],
}

/** `none`: hookless pool. `allowlisted`: a reviewed hook. `unlisted`: any other hook, flagged in the UI. */
type XSwapV4HookStatus = 'none' | 'allowlisted' | 'unlisted'

type XSwapV4HookInfo = { status: XSwapV4HookStatus; address?: string; name?: string }

export function isXSwapV4Leg(leg: XSwapLeg): leg is XSwapSwapLeg & { venue: 'uniswap-v4' } {
  return leg.type === 'swap' && leg.venue === 'uniswap-v4'
}

/** Case-insensitive: the API may send addresses checksummed or not. Pool ids compare the same way. */
function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** The leg's pool key fields, from the leg itself or its `poolKey`. */
function poolKeyField<K extends 'fee' | 'tickSpacing' | 'hooks'>(leg: XSwapSwapLeg, key: K) {
  return leg[key] ?? leg.poolKey?.[key]
}

/** The hook of a `pools[]` entry; only a V4 pool has one. */
function poolHook(pool: NonNullable<XSwapSwapLeg['pools']>[number]): string | undefined {
  return pool.protocol === 'v4' ? pool.hooks ?? pool.poolKey?.hooks : undefined
}

/** The non-zero hooks of a leg: a V4 leg's own pool key, then the V4 pools of `pools[]` (any venue). */
function legHooks(leg: XSwapSwapLeg): string[] {
  const hooks = [isXSwapV4Leg(leg) ? poolKeyField(leg, 'hooks') : undefined, ...(leg.pools ?? []).map(poolHook)]
  return hooks.filter((hook): hook is string => Boolean(hook) && !sameAddress(hook as string, zeroAddress))
}

/**
 * The hook of a leg checked against the UI's own allowlist for the leg's chain: the leg's own pool and the pools in
 * `pools[]` (a Trading API `uniswap` leg can go through V4 pools). Any unlisted hook makes the leg `unlisted`. The UI
 * does not trust the backend's `hookStatus`: a route from another source (e.g. the Trading API) may use any pool.
 */
export function xswapV4HookInfo(
  leg: XSwapSwapLeg,
  allowlist: Readonly<Record<number, readonly XSwapV4Hook[]>> = XSWAP_V4_HOOK_ALLOWLIST,
): XSwapV4HookInfo {
  const hooks = legHooks(leg)
  const entryOf = (hook: string) => allowlist[leg.chainId]?.find((entry) => sameAddress(entry.address, hook))
  const unlisted = hooks.find((hook) => !entryOf(hook))
  if (unlisted) {
    const pool = leg.pools?.find((p) => poolHook(p) === unlisted)
    return { status: 'unlisted', address: unlisted, name: pool ? pool.hookName : leg.hookName }
  }
  if (!hooks.length) {
    return { status: 'none' }
  }
  return { status: 'allowlisted', address: hooks[0], name: entryOf(hooks[0])?.name }
}

/** Whether any swap leg of the route goes through a V4 pool whose hook is not on the allowlist. */
export function xswapHasUnlistedHook(legs: XSwapLeg[] | undefined): boolean {
  return Boolean(legs?.some((leg) => leg.type === 'swap' && xswapV4HookInfo(leg).status === 'unlisted'))
}

/** A fee in pips (1e6 = 100%) as a percentage: `2000` is `0.2%`, `500` is `0.05%`, `12345` is `1.2345%`. */
export function formatXSwapFeePips(pips: number): string {
  if (!Number.isInteger(pips) || pips < 0) {
    return `${pips}`
  }
  const whole = Math.floor(pips / 10_000)
  const fraction = String(pips % 10_000)
    .padStart(4, '0')
    .replace(/0+$/, '')
  return `${whole}${fraction ? `.${fraction}` : ''}%`
}

/**
 * The fee of a V4 leg: the pool key fee, or for a dynamic-fee pool the current `lpFee` read with the quote (it can
 * change before the swap runs). `pips` is undefined when a dynamic pool came without `lpFee`.
 */
type XSwapV4Fee = { dynamic: boolean; pips?: number; tickSpacing?: number }

export function xswapV4Fee(leg: XSwapSwapLeg): XSwapV4Fee | undefined {
  const fee = poolKeyField(leg, 'fee')
  const tickSpacing = poolKeyField(leg, 'tickSpacing')
  if (fee === undefined && tickSpacing === undefined) {
    return undefined
  }
  const dynamic = fee === XSWAP_V4_DYNAMIC_FEE_FLAG
  return { dynamic, pips: dynamic ? leg.lpFee : fee, tickSpacing }
}

/** Whether the route has a dynamic-fee V4 pool, whose fee can move between the quote and the swap. */
export function xswapHasDynamicFee(legs: XSwapLeg[] | undefined): boolean {
  return Boolean(legs?.some((leg) => isXSwapV4Leg(leg) && xswapV4Fee(leg)?.dynamic))
}

/** The `poolId` of each V4 leg in route order (`keccak256(abi.encode(PoolKey))`); undefined when there is none. */
export function xswapV4PoolIds(legs: XSwapLeg[] | undefined): string[] | undefined {
  const poolIds = (legs ?? []).flatMap((leg) => (isXSwapV4Leg(leg) && leg.poolId ? [leg.poolId] : []))
  return poolIds.length ? poolIds : undefined
}

/**
 * The pools to send back on refresh and permit, so the swap fills the ones the user was shown. Only the API's own
 * `xswap` routes can be pinned: it answers `pool_mismatch` to a refresh of any other route with `poolIds`, even one that
 * names a V4 pool (e.g. from the Trading API). Those rely on `isSameXSwapV4Pools` alone.
 */
export function xswapPinnedPoolIds(quote: Pick<XSwapQuote, 'provider' | 'legs'>): string[] | undefined {
  return quote.provider === 'xswap' ? xswapV4PoolIds(quote.legs) : undefined
}

/** Every V4 pool a route fills, in order: the V4 pools of each swap leg's `pools[]` (any venue), else its `poolId`. */
function allV4PoolIds(legs: XSwapLeg[] | undefined): string[] {
  return (legs ?? []).flatMap((leg) => {
    if (leg.type !== 'swap') {
      return []
    }
    const nested = (leg.pools ?? []).flatMap((pool) => (pool.protocol === 'v4' && pool.poolId ? [pool.poolId] : []))
    return nested.length ? nested : xswapV4PoolIds([leg]) ?? []
  })
}

/** Whether two routes fill the same V4 pools, in the same order, including pools nested in a mixed `uniswap` leg. */
export function isSameXSwapV4Pools(a: XSwapLeg[] | undefined, b: XSwapLeg[] | undefined): boolean {
  const left = allV4PoolIds(a)
  const right = allV4PoolIds(b)
  return left.length === right.length && left.every((id, i) => sameAddress(id, right[i]))
}
