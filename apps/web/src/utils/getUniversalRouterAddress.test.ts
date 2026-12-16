import { UNIVERSAL_ROUTER_ADDRESS } from '@uniswap/universal-router-sdk'
import { UniverseChainId } from 'uniswap/src/types/chains'
import { getUniversalRouterAddress } from 'utils/getUniversalRouterAddress'

describe('getUniversalRouterAddress', () => {
  it('returns the SDK address on a chain with a Universal Router', () => {
    expect(getUniversalRouterAddress(UniverseChainId.Mainnet)).toBe(UNIVERSAL_ROUTER_ADDRESS(UniverseChainId.Mainnet))
    expect(getUniversalRouterAddress(UniverseChainId.Sepolia)).toBe(UNIVERSAL_ROUTER_ADDRESS(UniverseChainId.Sepolia))
  })

  it('returns undefined on a chain the SDK does not know, where UNIVERSAL_ROUTER_ADDRESS throws', () => {
    expect(() => UNIVERSAL_ROUTER_ADDRESS(UniverseChainId.ArbitrumSepolia)).toThrow('Universal Router not deployed')
    expect(getUniversalRouterAddress(UniverseChainId.ArbitrumSepolia)).toBeUndefined()
    expect(getUniversalRouterAddress(UniverseChainId.BaseSepolia)).toBeUndefined()
  })

  // `legacy` mode encodes V2/V3 swaps with universal-router-sdk@2.2.0, whose inputs have 5 fields. Universal Router
  // 2.1.1+ (x-swap's JOC 2.1.2, used by `api` mode) reads a 6th, `uint256[] minHopPriceX36`, and reverts these inputs
  // with SliceOutOfBounds. So the patched SDK must keep JOC on x-swap's v1.4.3 routers (x-gate-project/x-swap-ui#126).
  it('keeps JOC on the Universal Router v1.4.3 that legacy calldata needs', () => {
    expect(getUniversalRouterAddress(UniverseChainId.JocTestnet)).toBe('0x13F8f8b4072b6b357D9bfFbaE0989DE9AE63A484')
    expect(getUniversalRouterAddress(UniverseChainId.JocMainnet)).toBe('0x3BE964818eF0505e0b126673926224f921379E8A')
  })

  it('returns undefined without a chain', () => {
    expect(getUniversalRouterAddress(undefined)).toBeUndefined()
  })
})
