import { MULTICALL_ADDRESSES } from '@uniswap/sdk-core'
import { UniverseChainId } from 'uniswap/src/types/chains'

/**
 * `UniswapInterfaceMulticall` per chain: sdk-core's map plus the chains the patched sdk-core does not know.
 *
 * Balances, the block timestamp and every other multicall read go through this contract, so a chain without an entry
 * shows no balance at all (x-gate-project/x-swap-ui#140).
 */
export const INTERFACE_MULTICALL_ADDRESSES: { [chainId: number]: string } = {
  ...MULTICALL_ADDRESSES,
  // JOC sandbox: `multicall2Address` in x-gate-project/uniswap-v4-playground deployments/v3-state-1337.json, a
  // UniswapInterfaceMulticall (multicall, getEthBalance, getCurrentBlockTimestamp).
  [UniverseChainId.JocSandbox]: '0x61BB3360Eee6B41b1002dD997121536841CFBaC2',
}
