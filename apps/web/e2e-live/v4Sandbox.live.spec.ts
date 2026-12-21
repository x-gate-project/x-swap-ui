import { test } from '@playwright/test'
import { parseEther } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

import { SANDBOX, fundSandboxWallet, grantRouterAllowance, jocSandbox } from './jocSandbox'
import { liveEnv } from './liveWallet'
import { V4RunResult, runV4Route } from './v4Route'

const JOC = { symbol: 'JOC', token: 'native' as const }
const XTA = { symbol: 'XTA', address: SANDBOX.XTA, token: SANDBOX.XTA }
const XTB = { symbol: 'XTB', address: SANDBOX.XTB, token: SANDBOX.XTB }

/**
 * Uniswap V4 swaps in `api` mode on the JOC sandbox (x-swap-ui#128, Permit2 flow of #133). Needs a UI built with
 * `REACT_APP_ENABLE_JOC_SANDBOX=true` and an x-swap API that serves chain 1337 (README.md, "JOC sandbox V4").
 *
 * Every run uses a fresh wallet, funded from `KEY` with 1 JOC and 5 XTA, so the first ERC-20 swap really is the
 * wallet's first: no allowance anywhere. The tests share it and run in order.
 */
test.describe.serial('Uniswap V4 (live, JOC sandbox)', () => {
  const key = generatePrivateKey()
  const address = privateKeyToAccount(key).address
  let rpc: string
  const results: V4RunResult[] = []

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    const env = liveEnv()
    rpc = env.RPC_JOC_SANDBOX || jocSandbox.rpcUrls.default.http[0]
    if (!process.env.LIVE_QUOTE_ONLY) {
      const hashes = await fundSandboxWallet(env.KEY, address, rpc)
      // eslint-disable-next-line no-console -- the run's wallet and funding txs
      console.log(`fresh wallet ${address}, funded: ${hashes.join(' ')}`)
    }
  })

  test.afterAll(() => {
    // eslint-disable-next-line no-console -- the table posted to the issue
    console.log(
      [
        '| Test | Time | Order | Txs (router commands) | Signatures |',
        '|---|---|---|---|---|',
        ...results.map(
          (r) =>
            `| ${r.name} | ${r.seconds} s | ${r.orderId ?? '-'} | ${r.txs
              .map((tx) => `\`${tx.hash}\`${tx.commands ? ` (${tx.commands})` : ''}`)
              .join('<br>')} | ${r.signatures.join(', ') || '-'} |`,
        ),
      ].join('\n'),
    )
  })

  test('ERC-20 -> ERC-20, first swap: approve Permit2, sign PermitSingle, one execute (0x0a10)', async ({ page }) => {
    results.push(
      await runV4Route(
        page,
        {
          name: 'xta-xtb-first',
          input: XTA,
          output: XTB,
          amount: '0.01',
          expect: { approvals: 1, signatures: 1, commands: '0x0a10' },
        },
        key,
        rpc,
      ),
    )
  })

  test('ERC-20 -> ERC-20 with a standing Permit2 allowance: no signature (0x10)', async ({ page }) => {
    if (!process.env.LIVE_QUOTE_ONLY) {
      // A user who approved more before: the token's allowance for Permit2 and Permit2's for the router cover the swap.
      await grantRouterAllowance(key, rpc, SANDBOX.XTA, parseEther('1'))
    }
    results.push(
      await runV4Route(
        page,
        {
          name: 'xta-xtb-allowance',
          input: XTA,
          output: XTB,
          amount: '0.01',
          expect: { approvals: 0, signatures: 0, commands: '0x10' },
        },
        key,
        rpc,
      ),
    )
  })

  test('native JOC in: no approval, no signature', async ({ page }) => {
    // The best exact-input route is the WJOCT/XTA dynamic-fee pool: WRAP_ETH + V4_SWAP (0x0b10).
    results.push(
      await runV4Route(
        page,
        {
          name: 'joc-xta',
          input: JOC,
          output: XTA,
          amount: '0.01',
          expect: { approvals: 0, signatures: 0, commands: '0x0b10' },
        },
        key,
        rpc,
      ),
    )
  })

  test('native JOC in, exact output through the native pool: value = amountInMax, change swept back (0x1004)', async ({
    page,
  }) => {
    results.push(
      await runV4Route(
        page,
        {
          name: 'joc-xta-exact-out',
          input: JOC,
          output: XTA,
          amount: '0.005',
          exactOutput: true,
          expect: { approvals: 0, signatures: 0, commands: '0x1004' },
        },
        key,
        rpc,
      ),
    )
  })

  test('native JOC out through the native pool: approve Permit2, sign PermitSingle (0x0a10)', async ({ page }) => {
    // 1 XTA: below it the V3 XTA/WJOCT pool + unwrap pays more, and the route is not V4.
    results.push(
      await runV4Route(
        page,
        {
          name: 'xta-joc',
          input: XTA,
          output: JOC,
          amount: '1',
          expect: { approvals: 1, signatures: 1, commands: '0x0a10' },
        },
        key,
        rpc,
      ),
    )
  })
})
