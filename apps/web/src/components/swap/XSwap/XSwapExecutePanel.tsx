import { Percent } from '@uniswap/sdk-core'
import { ButtonLight, ButtonPrimary } from 'components/Button'
import { GrayCard } from 'components/Card'
import Loader from 'components/Icons/LoadingSpinner'
import { wagmiConfig } from 'components/Web3Provider/wagmi'
import { XSwapNativeRefundNote, XSwapUnlistedHookWarning } from 'components/swap/XSwap/XSwapRouteLegs'
import {
  ErrorText,
  Label,
  Muted,
  Row,
  TxLink,
  useXSwapNativeSymbol,
  xswapProviderName,
  xswapRouteKey,
} from 'components/swap/XSwap/shared'
import confirmPriceImpactWithoutFee from 'components/swap/confirmPriceImpactWithoutFee'
import useSelectChain from 'hooks/useSelectChain'
import { t } from 'i18n'
import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { Text } from 'rebass'
import { XSwapApiError, permitXSwapQuote, refreshXSwapQuote, registerXSwapOrder } from 'state/xswap/client'
import { getXSwapErrorMessage, toXSwapError } from 'state/xswap/errors'
import {
  XSwapApprovalTimeoutError,
  XSwapExecutionDeps,
  XSwapPayee,
  XSwapPermitRejectedError,
  XSwapPlanError,
  XSwapQuoteChangedError,
  XSwapQuoteExpiredError,
  XSwapRegisterError,
  XSwapStep,
  XSwapStepKind,
  XSwapTxRevertedError,
  executeXSwapQuote,
} from 'state/xswap/execute'
import { getXSwapFeeOverrides } from 'state/xswap/fees'
import { useXSwapRequote } from 'state/xswap/hooks'
import { useAddXSwapOrderToHistory, useXSwapTxAdder } from 'state/xswap/transactions'
import { XSwapOrder, XSwapPermitTypedData, XSwapQuote, XSwapTx } from 'state/xswap/types'
import { getXSwapFlow, isXSwapExactOutput, isXSwapInsufficientBalance } from 'state/xswap/utils'
import styled from 'styled-components'
import { ThemedText } from 'theme/components'
import { InterfaceChainId } from 'uniswap/src/types/chains'
import { logger } from 'utilities/src/logger/logger'
import { didUserReject } from 'utils/swapErrorToUserReadableMessage'
import { estimateFeesPerGas, getAccount, getPublicClient, sendTransaction, signTypedData } from 'wagmi/actions'

type WagmiChainId = (typeof wagmiConfig)['chains'][number]['id']

const RECEIPT_POLL_MS = 4_000

const Steps = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`

const Dot = styled.span<{ $status: XSwapStep['status'] }>`
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${({ theme, $status }) =>
    $status === 'done'
      ? theme.success
      : $status === 'error'
        ? theme.critical
        : $status === 'pending'
          ? theme.surface3
          : theme.accent1};
`

function stepLabel(kind: XSwapStepKind, sameChain: boolean): string {
  switch (kind) {
    case 'permit':
      return t('xswap.execute.step.permit')
    case 'approve-reset':
      return t('xswap.execute.step.approveReset')
    case 'approve':
      return t('xswap.execute.step.approve')
    case 'permit2-approve':
      return t('xswap.execute.step.permit2Approve')
    case 'deposit':
      return sameChain ? t('xswap.execute.step.swap') : t('xswap.execute.step.deposit')
  }
}

/** Signs and sends from the connected wallet through wagmi, switching to the right chain first. */
function useXSwapExecutionDeps(): XSwapExecutionDeps {
  const selectChain = useSelectChain()
  return useMemo(() => {
    const ensureChain = async (chainId: number) => {
      if (getAccount(wagmiConfig).chainId !== chainId) {
        const switched = await selectChain(chainId as InterfaceChainId)
        if (!switched) {
          throw new Error(t('xswap.execute.error.switchChain'))
        }
      }
    }
    return {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      refreshQuote: (quoteId, poolIds) => refreshXSwapQuote(quoteId, poolIds),
      permitQuote: (quoteId, signature, poolIds) => permitXSwapQuote(quoteId, signature, poolIds),
      registerOrder: (params) => registerXSwapOrder(params),
      signPermit: async ({ domain, types, primaryType, message }: XSwapPermitTypedData) => {
        await ensureChain(domain.chainId)
        // Permit2's `PermitSingle` (planXSwapTxs checked the shape): uint160 amount and uint256 sigDeadline go to the
        // wallet as bigints.
        return signTypedData(wagmiConfig, {
          domain: { ...domain, verifyingContract: domain.verifyingContract as `0x${string}` },
          types,
          primaryType,
          message: {
            ...message,
            details: { ...message.details, amount: BigInt(message.details.amount) },
            sigDeadline: BigInt(message.sigDeadline),
          },
        })
      },
      sendTx: async (tx: XSwapTx) => {
        await ensureChain(tx.chainId)
        const feeOverrides = await getXSwapFeeOverrides(tx.chainId, (chainId) =>
          estimateFeesPerGas(wagmiConfig, { chainId: chainId as WagmiChainId }),
        )
        return sendTransaction(wagmiConfig, {
          chainId: tx.chainId as WagmiChainId,
          to: tx.to as `0x${string}`,
          data: tx.data as `0x${string}`,
          value: BigInt(tx.value),
          gas: tx.gasLimit ? BigInt(tx.gasLimit) : undefined,
          ...feeOverrides,
        })
      },
      waitForTx: async (chainId, hash, signal) => {
        // Polls the receipt itself rather than through viem's waitForTransactionReceipt, which cannot be stopped and
        // polls forever when the RPC fails. A reverted receipt is returned as one (`XSwapTxRevertedError`), not thrown.
        const client = getPublicClient(wagmiConfig, { chainId: chainId as WagmiChainId })
        if (!client) {
          throw new Error(`no client for chain ${chainId}`)
        }
        while (!signal.aborted) {
          try {
            const receipt = await client.getTransactionReceipt({ hash: hash as `0x${string}` })
            return receipt.status === 'success'
          } catch {
            // Not mined yet, or the RPC is failing: the executor asks the API as well.
          }
          await new Promise((resolve) => setTimeout(resolve, RECEIPT_POLL_MS))
        }
        throw new Error('aborted')
      },
    } satisfies XSwapExecutionDeps
  }, [selectChain])
}

type ExecutionError = { message: string; depositHash?: { chainId: number; hash: string } }

function toExecutionError(error: unknown, chainId: number): ExecutionError {
  if (didUserReject(error)) {
    return { message: t('xswap.execute.error.rejected') }
  }
  if (error instanceof XSwapQuoteExpiredError) {
    return { message: t('xswap.execute.error.quoteExpired') }
  }
  if (error instanceof XSwapQuoteChangedError) {
    return { message: t('xswap.execute.error.quoteChanged') }
  }
  if (error instanceof XSwapTxRevertedError) {
    return { message: t('xswap.execute.error.reverted') }
  }
  if (error instanceof XSwapApprovalTimeoutError) {
    return { message: t('xswap.execute.error.approvalTimeout') }
  }
  if (error instanceof XSwapPlanError) {
    return { message: t('xswap.execute.error.invalidPlan') }
  }
  if (error instanceof XSwapRegisterError) {
    return { message: t('xswap.execute.error.register'), depositHash: { chainId, hash: error.txHash } }
  }
  if (error instanceof XSwapPermitRejectedError) {
    return { message: t('xswap.execute.error.permitRejected') }
  }
  if (error instanceof XSwapApiError) {
    return { message: getXSwapErrorMessage(toXSwapError(error)) }
  }
  return { message: t('xswap.execute.error.generic') }
}

type Props = {
  /** The route to execute: the one picked in the details dropdown, `best` by default. */
  quote: XSwapQuote
  /** A route of this quote that can be sent while `quote` is priced only: the panel offers to switch to it. */
  executableAlternative?: XSwapQuote
  /** Picks a route by `xswapRouteKey`. */
  onSelectRoute?: (routeKey: string) => void
  /** Why the swap cannot go on (no wallet, no balance, …); shown on the button. */
  inputError?: ReactNode
  /**
   * Why the last attempt was dropped for a new quote (e.g. the price or route changed). The new quote replaces the panel's
   * content, so the parent keeps the message until the next attempt or another swap.
   */
  requoteNotice?: string
  /** Sets or clears `requoteNotice`. */
  onRequoteNotice?: (notice: string | undefined) => void
  /** Who the output must go to; every quote sent is checked against it. */
  payee?: XSwapPayee
  onExecutingChange: (executing: boolean) => void
  onOrder: (order: XSwapOrder) => void
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`

/**
 * Executes an API route, same-chain (`local`) or cross-chain: sends its approvals, signs its Permit2 `permit` when it
 * offers one, sends the deposit (the swap itself for `local`) and registers the order. A priced-only route
 * (`executable: false`) has nothing to sign, so it gets no button.
 */
export function XSwapExecutePanel({
  quote: selected,
  executableAlternative,
  onSelectRoute,
  inputError,
  requoteNotice,
  onRequoteNotice,
  payee,
  onExecutingChange,
  onOrder,
}: Props) {
  const deps = useXSwapExecutionDeps()
  const requote = useXSwapRequote()
  const addTx = useXSwapTxAdder()
  const addOrderToHistory = useAddXSwapOrderToHistory()

  // While executing, the quote being sent is pinned (it may be refreshed).
  const [executing, setExecuting] = useState<XSwapQuote>()
  const [steps, setSteps] = useState<XSwapStep[]>()
  const [registering, setRegistering] = useState(false)
  const [error, setError] = useState<ExecutionError>()
  const quote = executing ?? selected
  const sameChain = getXSwapFlow(quote.routeClass) === 'same-chain'

  // Another amount, pair or route drops the previous attempt's progress and error; a re-quote of the same one does not.
  const attemptKey = [
    xswapRouteKey(selected),
    selected.tokenIn.chainId,
    selected.tokenIn.address,
    selected.tokenOut.chainId,
    selected.tokenOut.address,
    // An exact-output re-quote moves the quoted input, not the amount the user asked for.
    isXSwapExactOutput(selected) ? `out:${selected.minOutputAmount}` : selected.inputAmount,
    selected.recipient ?? '',
  ].join('|')
  useEffect(() => {
    setSteps(undefined)
    setError(undefined)
  }, [attemptKey])

  useEffect(() => onExecutingChange(Boolean(executing)), [executing, onExecutingChange])
  // The panel can unmount mid-execution (wallet disconnected, pair cleared): never leave the form locked.
  useEffect(() => () => onExecutingChange(false), [onExecutingChange])

  const execute = useCallback(async () => {
    // The router's review flow asks for the same confirmation; an API swap has no review step.
    if (!confirmPriceImpactWithoutFee(new Percent(Math.round(selected.priceImpactBps), 10_000))) {
      return
    }
    setExecuting(selected)
    setError(undefined)
    onRequoteNotice?.(undefined)
    setSteps(undefined)
    setRegistering(false)
    try {
      const order = await executeXSwapQuote(selected, deps, {
        payee,
        onQuote: setExecuting,
        onPlan: setSteps,
        onStep: (index, patch) =>
          setSteps((current) => current?.map((step, i) => (i === index ? { ...step, ...patch } : step))),
        onTxSent: (tx, hash, sentQuote) => {
          const from = getAccount(wagmiConfig).address
          if (from) {
            addTx(tx, hash, sentQuote, from)
          }
        },
        onRegistering: () => setRegistering(true),
      })
      setSteps(undefined)
      addOrderToHistory(order)
      onOrder(order)
    } catch (e) {
      logger.warn('XSwapExecutePanel', 'execute', 'x-swap order failed', e)
      setSteps((current) => current?.map((step) => (step.status === 'active' ? { ...step, status: 'error' } : step)))
      const executionError = toExecutionError(e, selected.tokenIn.chainId)
      setError(executionError)
      // After a timeout the next quote tells whether the approval took effect meanwhile.
      if (
        e instanceof XSwapQuoteExpiredError ||
        e instanceof XSwapQuoteChangedError ||
        e instanceof XSwapApprovalTimeoutError
      ) {
        // The re-quote drops the cached quote, so this panel goes away until the new one is back: the parent keeps the
        // message for it.
        onRequoteNotice?.(executionError.message)
        requote()
      }
    } finally {
      setExecuting(undefined)
      setRegistering(false)
    }
  }, [addOrderToHistory, addTx, deps, onOrder, onRequoteNotice, payee, requote, selected])

  const busy = Boolean(executing)
  const nativeSymbol = useXSwapNativeSymbol()
  // This attempt's error, else why the previous attempt was dropped for this quote.
  const shownError = error ?? (requoteNotice ? { message: requoteNotice } : undefined)

  return (
    <Wrapper data-testid="xswap-execute">
      {/* A hook off the allowlist can change the fill: say so before the user signs. */}
      <XSwapUnlistedHookWarning legs={quote.legs} />
      {/* Exact output of the native token: the wallet sends `amountInMax` and gets the unspent part back. */}
      <XSwapNativeRefundNote quote={quote} nativeSymbol={nativeSymbol(quote.tokenIn.chainId)} />
      {isXSwapInsufficientBalance(quote) ? (
        // Priced only because the wallet holds less than the input (x-swap-api#43): say so, not "quote only". The form's
        // own check names the token once the balance is read.
        <ButtonPrimary $borderRadius="16px" disabled={true} data-testid="xswap-insufficient-balance">
          <Text fontSize={20}>{inputError ?? t('common.insufficientBalance.error')}</Text>
        </ButtonPrimary>
      ) : !quote.executable ? (
        // Priced only: contracts are not deployed on this route yet, there is nothing to sign.
        <GrayCard style={{ textAlign: 'center' }} data-testid="xswap-quote-only">
          <ThemedText.DeprecatedMain mb="4px">{t('xswap.execute.quoteOnly')}</ThemedText.DeprecatedMain>
          {executableAlternative && onSelectRoute && (
            <ButtonLight
              mt="12px"
              onClick={() => onSelectRoute(xswapRouteKey(executableAlternative))}
              data-testid="xswap-switch-route"
            >
              {t('xswap.execute.switchRoute', { provider: xswapProviderName(executableAlternative.provider) })}
            </ButtonLight>
          )}
        </GrayCard>
      ) : (
        <ButtonPrimary
          $borderRadius="16px"
          disabled={busy || Boolean(inputError)}
          onClick={execute}
          data-testid="xswap-execute-button"
        >
          <Row style={{ justifyContent: 'center' }}>
            {busy && !inputError && <Loader size="20px" />}
            <Text fontSize={20}>
              {inputError ??
                (busy ? t('xswap.execute.inProgress') : error ? t('common.tryAgain.error') : t('common.swap'))}
            </Text>
          </Row>
        </ButtonPrimary>
      )}

      {steps && (
        <Steps data-testid="xswap-execute-steps">
          {steps.map((step, i) => (
            <li key={i}>
              <Row style={{ justifyContent: 'flex-start' }}>
                <Dot $status={step.status} />
                <Label>
                  {i + 1}. {stepLabel(step.kind, sameChain)}
                </Label>
                {step.hash && <TxLink chainId={step.chainId} hash={step.hash} />}
              </Row>
            </li>
          ))}
        </Steps>
      )}
      {registering && <Muted>{t('xswap.execute.registering')}</Muted>}

      {shownError && (
        <ErrorText data-testid="xswap-execute-error">
          {shownError.message}
          {shownError.depositHash && (
            <>
              {' '}
              <TxLink chainId={shownError.depositHash.chainId} hash={shownError.depositHash.hash} />
            </>
          )}
        </ErrorText>
      )}
    </Wrapper>
  )
}
