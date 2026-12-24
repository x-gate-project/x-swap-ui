import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { XSwapExecutePanel } from 'components/swap/XSwap/XSwapExecutePanel'
import { XSwapQuoteChangedError, executeXSwapQuote } from 'state/xswap/execute'
import { XSwapQuote } from 'state/xswap/types'
import { ThemeProvider } from 'styled-components'
import { getTheme } from 'theme'

const requote = jest.fn()

jest.mock('components/Web3Provider/wagmi', () => ({ wagmiConfig: {} }))
jest.mock('wagmi/actions', () => ({
  estimateFeesPerGas: jest.fn(),
  getAccount: () => ({ address: '0x0000000000000000000000000000000000000001', chainId: 1337 }),
  getPublicClient: jest.fn(),
  sendTransaction: jest.fn(),
  signTypedData: jest.fn(),
}))
jest.mock('hooks/useSelectChain', () => () => jest.fn())
jest.mock('components/swap/confirmPriceImpactWithoutFee', () => () => true)
jest.mock('state/xswap/hooks', () => ({
  useXSwapRequote: () => requote,
  useXSwapChains: () => ({ chains: [], chainIds: [], loading: false }),
}))
jest.mock('state/xswap/transactions', () => ({
  useXSwapTxAdder: () => jest.fn(),
  useAddXSwapOrderToHistory: () => jest.fn(),
}))
jest.mock('state/xswap/execute', () => ({
  ...jest.requireActual('state/xswap/execute'),
  executeXSwapQuote: jest.fn(),
}))

const XTA = '0x45DE45AEdb3363D0089E0444331Cf9928030575A'
const XTB = '0xF9f52F2587ad35703743f1FA9079b640EbE0b909'

const QUOTE = {
  quoteId: 'q1',
  provider: 'xswap',
  routing: 'SWAP',
  routeClass: 'local',
  tokenIn: { chainId: 1337, address: XTA },
  tokenOut: { chainId: 1337, address: XTB },
  type: 'EXACT_INPUT',
  inputAmount: '10000000000000000',
  outputAmount: '9500000000000000',
  minOutputAmount: '9400000000000000',
  priceImpactBps: 10,
  fees: { lp: '0', relayer: '0', gas: '0', app: '0' },
  etaSec: 30,
  expiresAt: Date.now() + 60_000,
  executable: true,
  destSwap: false,
  shape: 'swap',
  txs: [{ chainId: 1337, kind: 'deposit', to: XTB, data: '0x', value: '0' }],
  score: 1,
} as XSwapQuote

function renderPanel(props: Partial<Parameters<typeof XSwapExecutePanel>[0]> = {}) {
  return render(
    <ThemeProvider theme={getTheme(false)}>
      <XSwapExecutePanel quote={QUOTE} onExecutingChange={jest.fn()} onOrder={jest.fn()} {...props} />
    </ThemeProvider>,
  )
}

describe('XSwapExecutePanel', () => {
  beforeEach(() => {
    requote.mockReset()
    jest.mocked(executeXSwapQuote).mockReset()
  })

  it('says the balance is short, not "quote only", for an insufficient_balance quote', () => {
    renderPanel({
      quote: { ...QUOTE, executable: false, unexecutableReason: 'insufficient_balance', txs: [] },
      inputError: 'Insufficient XTA balance',
    })
    const button = screen.getByTestId('xswap-insufficient-balance')
    expect(button).toBeDisabled()
    expect(button).toHaveTextContent('Insufficient XTA balance')
    expect(screen.queryByTestId('xswap-quote-only')).toBeNull()
  })

  it('falls back to a generic balance message without an input error', () => {
    renderPanel({ quote: { ...QUOTE, executable: false, unexecutableReason: 'insufficient_balance', txs: [] } })
    expect(screen.getByTestId('xswap-insufficient-balance')).toHaveTextContent('Insufficient balance')
  })

  it('keeps the quote-only message for a route that is not live', () => {
    renderPanel({ quote: { ...QUOTE, executable: false, txs: [] } })
    expect(screen.getByTestId('xswap-quote-only')).toBeInTheDocument()
    expect(screen.queryByTestId('xswap-insufficient-balance')).toBeNull()
  })

  it('shows the notice the parent kept from the previous attempt', () => {
    renderPanel({ requoteNotice: 'The price or route changed. Review the new quote and try again.' })
    expect(screen.getByTestId('xswap-execute-error')).toHaveTextContent('The price or route changed.')
  })

  it('hands the message to the parent and re-quotes when the route changed', async () => {
    jest.mocked(executeXSwapQuote).mockRejectedValue(new XSwapQuoteChangedError('route'))
    // The panel logs the failed attempt.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const onRequoteNotice = jest.fn()
    renderPanel({ onRequoteNotice })

    await act(async () => {
      fireEvent.click(screen.getByTestId('xswap-execute-button'))
    })

    await waitFor(() => expect(requote).toHaveBeenCalledTimes(1))
    // Cleared when the attempt starts, then set to why it was dropped.
    expect(onRequoteNotice).toHaveBeenNthCalledWith(1, undefined)
    expect(onRequoteNotice).toHaveBeenLastCalledWith('The price or route changed. Review the new quote and try again.')
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
