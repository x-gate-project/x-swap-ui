import {
  MOCK_ALLOWLISTED_HOOK,
  MOCK_UNLISTED_HOOK,
  MOCK_V4_DYNAMIC_LEG,
  MOCK_V4_HOOKLESS_LEG,
  MOCK_V4_UNLISTED_HOOK_LEG,
} from 'state/xswap/fixtures/v4'
import { XSwapSwapLeg } from 'state/xswap/types'
import {
  JOC_SANDBOX_CHAIN_ID,
  formatXSwapFeePips,
  isSameXSwapV4Pools,
  isXSwapExactOutputChain,
  isXSwapV4Leg,
  xswapHasDynamicFee,
  xswapHasUnlistedHook,
  xswapPinnedPoolIds,
  xswapV4Fee,
  xswapV4HookInfo,
  xswapV4PoolIds,
} from 'state/xswap/v4'

const V3_LEG: XSwapSwapLeg = {
  type: 'swap',
  chainId: JOC_SANDBOX_CHAIN_ID,
  tokenIn: MOCK_V4_HOOKLESS_LEG.tokenIn,
  tokenOut: MOCK_V4_HOOKLESS_LEG.tokenOut,
  amountIn: '1',
  expectedOut: '1',
  minOut: '1',
  venue: 'uniswap-v3',
  path: { tokens: [MOCK_V4_HOOKLESS_LEG.tokenIn, MOCK_V4_HOOKLESS_LEG.tokenOut], fees: [3000] },
}

describe('formatXSwapFeePips', () => {
  it.each([
    [2000, '0.2%'],
    [500, '0.05%'],
    [12345, '1.2345%'],
    [3000, '0.3%'],
    [100, '0.01%'],
    [1, '0.0001%'],
    [10_000, '1%'],
    [1_000_000, '100%'],
    [0, '0%'],
  ])('formats %i pips as %s', (pips, expected) => {
    expect(formatXSwapFeePips(pips)).toBe(expected)
  })
})

describe('xswapV4HookInfo', () => {
  it('shows no hook for a hookless pool', () => {
    expect(xswapV4HookInfo(MOCK_V4_HOOKLESS_LEG)).toEqual({ status: 'none' })
    expect(xswapV4HookInfo({ ...MOCK_V4_HOOKLESS_LEG, hooks: undefined })).toEqual({ status: 'none' })
  })

  it('names an allowlisted hook, whatever the address case', () => {
    expect(xswapV4HookInfo(MOCK_V4_DYNAMIC_LEG)).toEqual({
      status: 'allowlisted',
      address: MOCK_ALLOWLISTED_HOOK,
      name: 'DynamicFeeHook',
    })
    const lower = { ...MOCK_V4_HOOKLESS_LEG, hooks: MOCK_ALLOWLISTED_HOOK.toLowerCase() }
    expect(xswapV4HookInfo(lower).status).toBe('allowlisted')
  })

  it('flags a hook that is not on the allowlist', () => {
    expect(xswapV4HookInfo(MOCK_V4_UNLISTED_HOOK_LEG)).toEqual({
      status: 'unlisted',
      address: MOCK_UNLISTED_HOOK,
      name: 'UnknownHook',
    })
  })

  it('flags an allowlisted hook on another chain, and ignores the backend hookStatus', () => {
    expect(xswapV4HookInfo({ ...MOCK_V4_DYNAMIC_LEG, chainId: 1 }).status).toBe('unlisted')
    expect(xswapV4HookInfo({ ...MOCK_V4_UNLISTED_HOOK_LEG, hookStatus: 'allowlisted' }).status).toBe('unlisted')
  })

  it('checks against the given allowlist', () => {
    const allowlist = { [JOC_SANDBOX_CHAIN_ID]: [{ address: MOCK_UNLISTED_HOOK, name: 'Reviewed', review: 'test' }] }
    expect(xswapV4HookInfo(MOCK_V4_UNLISTED_HOOK_LEG, allowlist)).toMatchObject({
      status: 'allowlisted',
      name: 'Reviewed',
    })
    expect(xswapV4HookInfo(MOCK_V4_DYNAMIC_LEG, allowlist).status).toBe('unlisted')
  })
})

describe('xswapV4HookInfo with pools[]', () => {
  const v4Pool = (hooks: string) => ({ protocol: 'v4' as const, poolId: '0xpool', fee: 3000, tickSpacing: 60, hooks })
  /** A Trading API `uniswap` leg: no pool fields at the top, its pools in `pools[]`. */
  const TRADING_API_LEG: XSwapSwapLeg = {
    ...V3_LEG,
    venue: 'uniswap',
    pools: [{ protocol: 'v3', fee: 3000 }, v4Pool(MOCK_ALLOWLISTED_HOOK)],
  }

  it('checks the V4 pools nested in a Trading API leg', () => {
    expect(xswapV4HookInfo(TRADING_API_LEG)).toEqual({
      status: 'allowlisted',
      address: MOCK_ALLOWLISTED_HOOK,
      name: 'DynamicFeeHook',
    })
    const unlisted = { ...TRADING_API_LEG, pools: [...(TRADING_API_LEG.pools ?? []), v4Pool(MOCK_UNLISTED_HOOK)] }
    expect(xswapV4HookInfo(unlisted)).toMatchObject({ status: 'unlisted', address: MOCK_UNLISTED_HOOK })
    expect(xswapHasUnlistedHook([unlisted])).toBe(true)
    expect(xswapHasUnlistedHook([TRADING_API_LEG])).toBe(false)
  })

  it('flags an unlisted pool hook behind an allowlisted leg hook', () => {
    const leg = { ...MOCK_V4_DYNAMIC_LEG, pools: [v4Pool(MOCK_ALLOWLISTED_HOOK), v4Pool(MOCK_UNLISTED_HOOK)] }
    expect(xswapV4HookInfo(leg)).toMatchObject({ status: 'unlisted', address: MOCK_UNLISTED_HOOK })
  })

  it('ignores hookless V4 pools and non-V4 pools', () => {
    const leg: XSwapSwapLeg = {
      ...V3_LEG,
      venue: 'uniswap',
      pools: [v4Pool('0x0000000000000000000000000000000000000000'), { protocol: 'v3', hooks: MOCK_UNLISTED_HOOK }],
    }
    expect(xswapV4HookInfo(leg)).toEqual({ status: 'none' })
  })
})

describe('isXSwapExactOutputChain', () => {
  it('allows exact output on the JOC sandbox only', () => {
    expect(isXSwapExactOutputChain(JOC_SANDBOX_CHAIN_ID)).toBe(true)
  })

  it.each([1, 8453, 81, 11155111, undefined])('keeps exact input only on chain %s', (chainId) => {
    expect(isXSwapExactOutputChain(chainId)).toBe(false)
  })
})

describe('xswapHasUnlistedHook', () => {
  it('is true only when a V4 leg has an unlisted hook', () => {
    expect(xswapHasUnlistedHook([MOCK_V4_HOOKLESS_LEG, MOCK_V4_DYNAMIC_LEG])).toBe(false)
    expect(xswapHasUnlistedHook([V3_LEG, MOCK_V4_UNLISTED_HOOK_LEG])).toBe(true)
    expect(xswapHasUnlistedHook([{ ...V3_LEG, hooks: MOCK_UNLISTED_HOOK }])).toBe(false)
    expect(xswapHasUnlistedHook(undefined)).toBe(false)
  })
})

describe('xswapV4Fee', () => {
  it('reads a static fee and the tick spacing', () => {
    expect(xswapV4Fee(MOCK_V4_HOOKLESS_LEG)).toEqual({ dynamic: false, pips: 3000, tickSpacing: 60 })
  })

  it('reads the current lpFee of a dynamic-fee pool from its pool key', () => {
    expect(xswapV4Fee(MOCK_V4_DYNAMIC_LEG)).toEqual({ dynamic: true, pips: 12345, tickSpacing: 10 })
    expect(xswapV4Fee({ ...MOCK_V4_DYNAMIC_LEG, lpFee: undefined })).toEqual({ dynamic: true, tickSpacing: 10 })
  })

  it('is undefined for a leg without pool fields', () => {
    expect(xswapV4Fee(V3_LEG)).toBeUndefined()
  })

  it('tells a route with a dynamic-fee pool', () => {
    expect(xswapHasDynamicFee([MOCK_V4_HOOKLESS_LEG, MOCK_V4_DYNAMIC_LEG])).toBe(true)
    expect(xswapHasDynamicFee([MOCK_V4_HOOKLESS_LEG])).toBe(false)
  })
})

describe('xswapV4PoolIds', () => {
  it('lists the V4 pools in route order and skips other legs', () => {
    expect(xswapV4PoolIds([MOCK_V4_DYNAMIC_LEG, V3_LEG, MOCK_V4_HOOKLESS_LEG])).toEqual([
      MOCK_V4_DYNAMIC_LEG.poolId,
      MOCK_V4_HOOKLESS_LEG.poolId,
    ])
  })

  it('is undefined without a V4 pool id', () => {
    expect(xswapV4PoolIds([V3_LEG])).toBeUndefined()
    expect(xswapV4PoolIds(undefined)).toBeUndefined()
  })

  it('compares the pools of two routes', () => {
    expect(isSameXSwapV4Pools([MOCK_V4_HOOKLESS_LEG], [{ ...MOCK_V4_HOOKLESS_LEG, amountIn: '2' }])).toBe(true)
    expect(isSameXSwapV4Pools([MOCK_V4_HOOKLESS_LEG], [MOCK_V4_UNLISTED_HOOK_LEG])).toBe(false)
    expect(isSameXSwapV4Pools([MOCK_V4_HOOKLESS_LEG], undefined)).toBe(false)
    expect(isSameXSwapV4Pools([V3_LEG], undefined)).toBe(true)
  })

  it('compares V4 pools nested in a mixed leg, and ignores its other pools', () => {
    const mixed = (v4PoolId: string, v3PoolId = '0xv3'): XSwapSwapLeg => ({
      ...V3_LEG,
      venue: 'uniswap',
      pools: [
        { protocol: 'v3', poolId: v3PoolId },
        { protocol: 'v4', poolId: v4PoolId },
      ],
    })
    expect(isSameXSwapV4Pools([mixed('0xaa')], [mixed('0xAA', '0xother')])).toBe(true)
    expect(isSameXSwapV4Pools([mixed('0xaa')], [mixed('0xbb')])).toBe(false)
    expect(isSameXSwapV4Pools([mixed('0xaa')], [V3_LEG])).toBe(false)
  })

  it('counts a pool named by both the leg and its pools[] once', () => {
    const { poolId } = MOCK_V4_HOOKLESS_LEG
    const both: XSwapSwapLeg = { ...MOCK_V4_HOOKLESS_LEG, pools: [{ protocol: 'v4', poolId }] }
    expect(isSameXSwapV4Pools([MOCK_V4_HOOKLESS_LEG], [both])).toBe(true)
  })

  it('pins only the routes of the xswap source', () => {
    const legs = [MOCK_V4_HOOKLESS_LEG]
    expect(xswapPinnedPoolIds({ provider: 'xswap', legs })).toEqual([MOCK_V4_HOOKLESS_LEG.poolId])
    expect(xswapPinnedPoolIds({ provider: 'uniswap', legs })).toBeUndefined()
  })

  it('tells V4 legs apart', () => {
    expect(isXSwapV4Leg(MOCK_V4_HOOKLESS_LEG)).toBe(true)
    expect(isXSwapV4Leg(V3_LEG)).toBe(false)
  })
})
