import { Page, expect, test } from '@playwright/test'
import { Address, Hex, formatUnits } from 'viem'

import { SwapPage } from '../e2e/support/swapPage'
import { SANDBOX, jocSandbox, routerCommands, sandboxBalance, sandboxGasPaid } from './jocSandbox'
import { liveWallet } from './liveWallet'
import { Side, pickToken, showTestnets } from './stargateRoute'

/** Each test's budget, from loading the page to a terminal order: an order still running after it is a failure. */
const LIVE_BUDGET_MS = 5 * 60_000
/** Kept at the end of the budget for the final screenshot and the log. */
const WRAP_UP_MS = 20_000

/** The JOC sandbox as the x-swap API names it in the token modal's chain picker. */
const SANDBOX_CHAIN_NAME = 'JOC sandbox'

type V4Side = Side & { token: Address | 'native' }

type V4Route = {
  name: string
  input: V4Side
  output: V4Side
  /** Typed into the sell field (exact input), or into the buy field with `exactOutput`. */
  amount: string
  exactOutput?: boolean
  /** What the wallet must be asked for: ERC-20 approvals sent, Permit2 signatures given. */
  expect: {
    approvals: number
    signatures: number
    /** The Universal Router commands of the swap tx, e.g. `0x0a10`. */
    commands: Hex
  }
}

export type V4RunResult = {
  name: string
  seconds: number
  orderId?: string
  txs: { hash: Hex; to: string; value: bigint; commands?: Hex }[]
  signatures: string[]
  /** Output received, and input spent, net of the gas the wallet paid. */
  received: bigint
  spent: bigint
}

type OrderBody = { id?: string; status?: string; provider?: string; actualInputAmount?: string }
type QuoteBody = {
  quoteId?: string
  type?: string
  inputAmount?: string
  outputAmount?: string
  minOutputAmount?: string
  amountInMax?: string
  legs?: { venue?: string; poolId?: string }[]
}

/**
 * Quotes `route` on the swap page with the wallet on the JOC sandbox, checks the route shows `Uniswap v4`, executes it
 * with the live wallet (`key`) and expects the order to end `Completed` within `LIVE_BUDGET_MS`. Then checks what the
 * wallet was asked for (approvals, Permit2 signatures, the swap's router commands) and what it received.
 * With `LIVE_QUOTE_ONLY` set it stops once the route is checked, and sends nothing.
 */
export async function runV4Route(page: Page, route: V4Route, key: Hex, rpc: string): Promise<V4RunResult> {
  test.setTimeout(LIVE_BUDGET_MS)
  const started = Date.now()
  const left = () => Math.max(1_000, started + LIVE_BUDGET_MS - WRAP_UP_MS - Date.now())
  const wallet = liveWallet(jocSandbox.id, key)
  await wallet.install(page)

  const apiLog: string[] = []
  let orderId: string | undefined
  let lastQuote: QuoteBody | undefined
  let actualInput: string | undefined
  page.on('response', async (r) => {
    const url = r.url()
    if (!url.includes('/api/xswap/v1/')) {
      return
    }
    const path = url.slice(url.indexOf('/api/xswap/v1/') + 13)
    const method = r.request().method()
    if (method === 'GET' && path.startsWith('/orders/')) {
      const order = (await r.json().catch(() => null)) as OrderBody | null
      actualInput = order?.actualInputAmount ?? actualInput
      return
    }
    if (method !== 'POST') {
      return
    }
    const body = (await r.json().catch(() => null)) as
      | (OrderBody & QuoteBody & { best?: QuoteBody; code?: string })
      | null
    if (path.startsWith('/orders')) {
      orderId = body?.id ?? orderId
      apiLog.push(`POST ${path} ${r.status()} id=${body?.id} provider=${body?.provider} status=${body?.status}`)
    } else if (path.startsWith('/quote')) {
      const quote = path === '/quote' ? body?.best : body ?? undefined
      if (quote?.quoteId) {
        lastQuote = quote
      }
      const legs = quote?.legs?.map((l) => `${l.venue}:${l.poolId?.slice(0, 10)}`).join('+')
      apiLog.push(
        `POST ${path} ${r.status()} type=${quote?.type ?? 'EXACT_INPUT'} in=${quote?.inputAmount} out=${
          quote?.outputAmount
        } max=${quote?.amountInMax} legs=${legs}${body?.code ? ` code=${body.code}` : ''}`,
      )
    }
  })

  const outBefore = await sandboxBalance(rpc, wallet.address, route.output.token)
  const inBefore = await sandboxBalance(rpc, wallet.address, route.input.token)
  const swap = new SwapPage(page)
  const shot = (step: string) =>
    page.screenshot({ path: test.info().outputPath(`${route.name}-${step}.png`), fullPage: true })
  const result: V4RunResult = {
    name: route.name,
    seconds: 0,
    txs: [],
    signatures: [],
    received: 0n,
    spent: 0n,
  }
  try {
    await swap.goto('?chain=joc_sandbox')
    await showTestnets(page)
    await pickToken(page, swap, 'input', route.input)
    await pickToken(page, swap, 'output', { ...route.output, chain: SANDBOX_CHAIN_NAME })
    if (route.exactOutput) {
      const field = swap.output.locator('.token-amount-input')
      await field.click()
      await field.pressSequentially(route.amount)
    } else {
      await swap.typeAmount(route.amount)
    }

    const details = await swap.openDetails()
    await expect(details.getByTestId('xswap-route-leg-swap').first()).toContainText('Uniswap v4')
    await expect(details.getByTestId('xswap-route-leg-v4-fee').first()).toBeVisible()
    if (route.exactOutput) {
      await expect(details.getByTestId('xswap-max-input')).toBeVisible()
      if (route.input.token === 'native') {
        await expect(page.getByTestId('xswap-native-refund-note')).toContainText('refunds the rest')
      }
    }
    await shot('1-route')
    if (process.env.LIVE_QUOTE_ONLY) {
      // The run's fresh wallet is not funded without transactions, so the quote is priced only: no execute check.
      test.info().annotations.push({ type: 'quote-only', description: 'LIVE_QUOTE_ONLY: not executed' })
      return result
    }

    // A refresh that fails mid-flow returns the panel to the quote; the user clicks again (stargateRoute.ts).
    for (let attempt = 1; ; attempt++) {
      await swap.execute()
      const shown = await swap.tracker
        .waitFor({ state: 'visible', timeout: Math.min(180_000, left()) })
        .then(() => true)
        .catch(() => false)
      if (shown) {
        break
      }
      wallet.log.push(`attempt ${attempt}: no order yet`)
      if (attempt === 3 || left() <= 1_000) {
        throw new Error(`no order after ${attempt} attempts`)
      }
    }
    await shot('2-submitted')

    // The timeline always lists "Completed" as a step; the order is terminal once "Updating…" is gone.
    await expect(swap.tracker, 'the order is not terminal within the 5-min budget').not.toContainText('Updating…', {
      timeout: left(),
    })
    const header = swap.tracker.getByText('Order', { exact: true }).locator('..')
    const badge = (await header.innerText()).replace(/^Order\s*/, '').trim()
    expect(badge).toBe('Completed')

    const approvals = wallet.sent.filter((tx) => tx.to.toLowerCase() === route.input.address?.toLowerCase())
    const swaps = wallet.sent.filter((tx) => tx.to.toLowerCase() === SANDBOX.universalRouter.toLowerCase())
    expect(approvals, 'ERC-20 approvals sent').toHaveLength(route.expect.approvals)
    expect(
      wallet.signed.filter((s) => s.primaryType === 'PermitSingle'),
      'Permit2 signatures',
    ).toHaveLength(route.expect.signatures)
    expect(swaps, 'one swap tx to the Universal Router').toHaveLength(1)
    expect(wallet.sent, 'no tx other than the approvals and the swap').toHaveLength(approvals.length + 1)
    expect(routerCommands(swaps[0].data)).toBe(route.expect.commands)

    // The order is filled on chain: the output arrived. Gas comes off the JOC balance, so a native side adds it back.
    const gas = await sandboxGasPaid(
      rpc,
      wallet.sent.map((tx) => tx.hash),
    )
    const outAfter = await sandboxBalance(rpc, wallet.address, route.output.token)
    const inAfter = await sandboxBalance(rpc, wallet.address, route.input.token)
    result.received = outAfter - outBefore + (route.output.token === 'native' ? gas : 0n)
    result.spent = inBefore - inAfter - (route.input.token === 'native' ? gas : 0n)
    if (route.exactOutput && lastQuote?.outputAmount) {
      expect(result.received, 'exact output received').toBe(BigInt(lastQuote.outputAmount))
    } else if (lastQuote?.minOutputAmount) {
      expect(result.received, 'at least the quoted minimum received').toBeGreaterThanOrEqual(
        BigInt(lastQuote.minOutputAmount),
      )
    }
    if (route.exactOutput && lastQuote?.amountInMax) {
      expect(result.spent, 'spent at most amountInMax').toBeLessThanOrEqual(BigInt(lastQuote.amountInMax))
      if (route.input.token === 'native') {
        // The router sweeps the unspent JOC back in the same tx.
        expect(swaps[0].value, 'native exact output sends amountInMax as value').toBe(BigInt(lastQuote.amountInMax))
        expect(result.spent, 'the unspent JOC came back').toBeLessThan(swaps[0].value)
      }
      // The order reports what the wallet spent, and the tracker shows it instead of amountInMax (#142).
      await expect.poll(() => actualInput, { message: 'actualInputAmount' }).toBe(result.spent.toString())
      await expect(swap.tracker.getByTestId('xswap-order-summary')).not.toContainText('up to')
    }
    return result
  } finally {
    result.seconds = Math.round((Date.now() - started) / 1000)
    result.orderId = orderId
    result.txs = wallet.sent.map((tx) => ({
      hash: tx.hash,
      to: tx.to,
      value: tx.value,
      commands: routerCommands(tx.data),
    }))
    result.signatures = wallet.signed.map((s) => s.primaryType)
    await shot('3-final').catch(() => undefined)
    const tracker = (await swap.tracker.innerText({ timeout: 1_000 }).catch(() => '')).replace(/\s+/g, ' ')
    const summary = [
      `== ${route.name} (${result.seconds} s) wallet=${wallet.address} order=${orderId}`,
      ...wallet.log,
      ...result.txs.map(
        (tx) => `tx ${tx.hash} to=${tx.to} value=${tx.value}${tx.commands ? ` commands=${tx.commands}` : ''}`,
      ),
      ...apiLog,
      `received: ${formatUnits(result.received, 18)} ${route.output.symbol}, spent: ${formatUnits(result.spent, 18)} ${
        route.input.symbol
      }`,
      `tracker: ${tracker}`,
    ].join('\n')
    await test.info().attach('live-log', { body: summary, contentType: 'text/plain' })
    // eslint-disable-next-line no-console -- the tx hashes and order ids are what a live run reports
    console.log(summary)
  }
}
