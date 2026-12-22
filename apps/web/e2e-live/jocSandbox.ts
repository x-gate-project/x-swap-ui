import {
  Address,
  Hex,
  createPublicClient,
  createWalletClient,
  decodeFunctionData,
  defineChain,
  erc20Abi,
  http,
  parseAbi,
  parseEther,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

/**
 * The JOC sandbox (chain 1337, Cancun EVM): Uniswap V4 and Universal Router 2.1.2 run there while JOC testnet and
 * mainnet lack Cancun (x-swap-ui#114). Addresses from x-gate-project/uniswap-v4-playground `deployments/1337.json`.
 */
export const jocSandbox = defineChain({
  id: 1337,
  name: 'JOC Sandbox',
  nativeCurrency: { name: 'JOC', symbol: 'JOC', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc-1.sandbox1.japanopenchain.org:8545/'] } },
})

export const SANDBOX = {
  universalRouter: '0x3a02EC29E060bC3a54b77F7D793E6e1F99a11fe0',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  XTA: '0x45DE45AEdb3363D0089E0444331Cf9928030575A',
  XTB: '0xF9f52F2587ad35703743f1FA9079b640EbE0b909',
} as const satisfies Record<string, Address>

const mintAbi = parseAbi(['function mint(address to, uint256 amount)'])
const permit2Abi = parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)'])
const executeAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable'])

function sandboxClients(key: Hex, rpc: string = jocSandbox.rpcUrls.default.http[0]) {
  const account = privateKeyToAccount(key)
  const transport = http(rpc)
  return {
    account,
    pub: createPublicClient({ chain: jocSandbox, transport }),
    wallet: createWalletClient({ account, chain: jocSandbox, transport }),
  }
}

/** Sends `jocAmount` JOC from `funderKey` and mints `xta` XTA (public `mint`) to `to`: a fresh wallet for a run. */
export async function fundSandboxWallet(funderKey: Hex, to: Address, rpc: string, jocAmount = '1', xta = '5') {
  const { pub, wallet } = sandboxClients(funderKey, rpc)
  const hashes = [
    await wallet.sendTransaction({ to, value: parseEther(jocAmount) }),
    await wallet.writeContract({
      address: SANDBOX.XTA,
      abi: mintAbi,
      functionName: 'mint',
      args: [to, parseEther(xta)],
    }),
  ]
  for (const hash of hashes) {
    const receipt = await pub.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') {
      throw new Error(`funding tx ${hash} reverted`)
    }
  }
  return hashes
}

/**
 * Gives the Universal Router a standing allowance of `amount` XTA through Permit2 from `key`'s wallet, as a user with
 * an earlier, larger approval has: the token's approval of Permit2 and Permit2's allowance for the router, valid 1 h.
 */
export async function grantRouterAllowance(key: Hex, rpc: string, token: Address, amount: bigint) {
  const { pub, wallet } = sandboxClients(key, rpc)
  const expiration = Math.floor(Date.now() / 1000) + 3600
  const hashes = [
    await wallet.writeContract({
      address: token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [SANDBOX.permit2, amount],
    }),
    await wallet.writeContract({
      address: SANDBOX.permit2,
      abi: permit2Abi,
      functionName: 'approve',
      args: [token, SANDBOX.universalRouter, amount, expiration],
    }),
  ]
  for (const hash of hashes) {
    const receipt = await pub.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') {
      throw new Error(`allowance tx ${hash} reverted`)
    }
  }
  return hashes
}

/** The wallet's balance of `token` (the zero address: native JOC). */
export async function sandboxBalance(rpc: string, owner: Address, token: Address | 'native'): Promise<bigint> {
  const pub = createPublicClient({ chain: jocSandbox, transport: http(rpc) })
  if (token === 'native') {
    return pub.getBalance({ address: owner })
  }
  return pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })
}

/** The JOC the txs `hashes` paid for gas, from their receipts. */
export async function sandboxGasPaid(rpc: string, hashes: Hex[]): Promise<bigint> {
  const pub = createPublicClient({ chain: jocSandbox, transport: http(rpc) })
  let paid = 0n
  for (const hash of hashes) {
    const receipt = await pub.waitForTransactionReceipt({ hash })
    paid += receipt.gasUsed * receipt.effectiveGasPrice
  }
  return paid
}

/** The Universal Router command bytes of an `execute` call, e.g. `0x0a10` (PERMIT2_PERMIT + V4_SWAP). */
export function routerCommands(data: Hex | undefined): Hex | undefined {
  if (!data) {
    return undefined
  }
  try {
    const { functionName, args } = decodeFunctionData({ abi: executeAbi, data })
    return functionName === 'execute' ? args[0] : undefined
  } catch {
    return undefined
  }
}
