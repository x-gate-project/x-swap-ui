import { MULTICALL_ADDRESSES } from '@uniswap/sdk-core'
import { INTERFACE_MULTICALL_ADDRESSES } from 'constants/multicall'
import { WRAPPED_NATIVE_CURRENCY, nativeOnChain } from 'constants/tokens'
import { UNIVERSE_CHAIN_INFO } from 'uniswap/src/constants/chains'
import { UniverseChainId, WEB_SUPPORTED_CHAIN_IDS } from 'uniswap/src/types/chains'

describe('JOC sandbox chain', () => {
  const env = process.env.REACT_APP_ENABLE_JOC_SANDBOX

  afterEach(() => {
    process.env.REACT_APP_ENABLE_JOC_SANDBOX = env
  })

  it('is not a supported chain without REACT_APP_ENABLE_JOC_SANDBOX', () => {
    expect(WEB_SUPPORTED_CHAIN_IDS).not.toContain(UniverseChainId.JocSandbox)
  })

  it('is a supported chain with REACT_APP_ENABLE_JOC_SANDBOX=true', () => {
    process.env.REACT_APP_ENABLE_JOC_SANDBOX = 'true'
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const chains = require('uniswap/src/types/chains')
      expect(chains.WEB_SUPPORTED_CHAIN_IDS).toContain(1337)
    })
  })

  it('has the sandbox RPC, no explorer and JOC as native currency', () => {
    const info = UNIVERSE_CHAIN_INFO[UniverseChainId.JocSandbox]
    expect(info.id).toBe(1337)
    expect(info.testnet).toBe(true)
    expect(info.rpcUrls.appOnly.http).toEqual(['https://rpc-1.sandbox1.japanopenchain.org:8545/'])
    expect(info.explorer.url).toBe('')
    expect(info.supportsClientSideRouting).toBe(false)

    const native = nativeOnChain(UniverseChainId.JocSandbox)
    expect(native.symbol).toBe('JOC')
    expect(native.wrapped.address).toBe('0x2d29009657e6e83581aA23d6d4D8D37Fa4c053CD')
    expect(WRAPPED_NATIVE_CURRENCY[UniverseChainId.JocSandbox]?.symbol).toBe('WJOCT')
  })

  it('has a multicall, so balances load on it', () => {
    expect(INTERFACE_MULTICALL_ADDRESSES[UniverseChainId.JocSandbox]).toBe('0x61BB3360Eee6B41b1002dD997121536841CFBaC2')
    // The other chains keep sdk-core's address.
    expect(INTERFACE_MULTICALL_ADDRESSES[UniverseChainId.Sepolia]).toBe(MULTICALL_ADDRESSES[UniverseChainId.Sepolia])
    expect(INTERFACE_MULTICALL_ADDRESSES[10081]).toBe(MULTICALL_ADDRESSES[10081])
    expect(MULTICALL_ADDRESSES[UniverseChainId.JocSandbox]).toBeUndefined()
  })
})
