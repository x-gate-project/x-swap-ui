import {
  AddressLink,
  Badge,
  ErrorText,
  Muted,
  formatXSwapTokenAmount,
  formatXSwapTokenSymbol,
  useXSwapChainName,
  useXSwapLegTokenLookup,
  useXSwapNativeSymbol,
  xswapProviderName,
} from 'components/swap/XSwap/shared'
import { t } from 'i18n'
import { XSwapTokenLookup } from 'state/xswap/hooks'
import { XSwapLeg, XSwapQuote, XSwapSwapLeg } from 'state/xswap/types'
import { formatXSwapUnits, xswapNativeRefundableInput } from 'state/xswap/utils'
import { formatXSwapFeePips, isXSwapV4Leg, xswapHasUnlistedHook, xswapV4Fee, xswapV4HookInfo } from 'state/xswap/v4'
import styled from 'styled-components'
import { ThemedText } from 'theme/components'

const List = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`

const Item = styled.li`
  display: flex;
  gap: 8px;
  align-items: flex-start;
`

const Index = styled.span`
  flex: none;
  width: 16px;
  color: ${({ theme }) => theme.neutral3};
  font-size: 12px;
  line-height: 20px;
`

const Body = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
`

const Title = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`

const VENUE_NAMES: Record<string, string> = {
  'uniswap-v4': 'Uniswap v4',
  'uniswap-v3': 'Uniswap v3',
  'uniswap-v2': 'Uniswap v2',
  uniswap: 'Uniswap',
}

/** Display name of a swap venue; a venue the UI does not know yet reads from its id (`foo-bar` → `Foo Bar`). */
export function xswapVenueName(venue: string): string {
  return (
    VENUE_NAMES[venue] ??
    venue
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((word) => word[0].toUpperCase() + word.slice(1))
      .join(' ')
  )
}

/** Bridges whose native fee pays LayerZero: XGate's OFT send and Stargate V2's Taxi send. */
const LAYERZERO_PROVIDERS = new Set(['xgate', 'stargate'])

/** Label of a bridge's native fee: the LayerZero fee for LayerZero bridges, a plain bridge fee otherwise. */
export function xswapNativeFeeLabel(provider: string | undefined): string {
  return provider && LAYERZERO_PROVIDERS.has(provider)
    ? t('xswap.route.fee.layerZero')
    : t('xswap.route.fee.bridgeNative')
}

/**
 * `Uniswap v3 → Across → Uniswap v2`: the route's legs at a glance, each swap by its venue and the bridge by its
 * provider, so composite routes of one shape but different venues can be told apart.
 */
export function xswapLegSummary(legs: XSwapLeg[] | undefined): string | undefined {
  if (!legs?.length) {
    return undefined
  }
  return legs
    .map((leg) => (leg.type === 'swap' ? xswapVenueName(leg.venue) : xswapProviderName(leg.provider)))
    .join(' → ')
}

/** The name of a route: its legs when it has more than one, its provider otherwise. */
export function xswapRouteName(route: Pick<XSwapQuote, 'provider' | 'legs'>): string {
  return ((route.legs?.length ?? 0) > 1 && xswapLegSummary(route.legs)) || xswapProviderName(route.provider)
}

/**
 * Whether a route's legs say more than the details rows: any route with a bridge, more than one leg, or a Uniswap v4
 * leg (its fee, tick spacing and hook are only shown in the legs).
 */
export function xswapShowsLegs(legs: XSwapLeg[] | undefined): boolean {
  return Boolean(legs?.some((leg) => leg.type === 'bridge' || isXSwapV4Leg(leg)) || (legs?.length ?? 0) > 1)
}

/** The fee of a V4 leg as text: `Fee 0.3% · Tick spacing 60`, or the current fee of a dynamic-fee pool. */
export function xswapV4FeeText(leg: XSwapSwapLeg): string | undefined {
  const fee = xswapV4Fee(leg)
  if (!fee) {
    return undefined
  }
  const parts: string[] = []
  if (fee.dynamic) {
    parts.push(
      fee.pips === undefined
        ? t('xswap.route.leg.dynamicFeeUnknown')
        : t('xswap.route.leg.dynamicFee', { fee: formatXSwapFeePips(fee.pips) }),
    )
  } else if (fee.pips !== undefined) {
    parts.push(t('xswap.route.leg.fee', { fee: formatXSwapFeePips(fee.pips) }))
  }
  if (fee.tickSpacing !== undefined) {
    parts.push(t('xswap.route.leg.tickSpacing', { tickSpacing: fee.tickSpacing }))
  }
  return parts.join(' · ') || undefined
}

/**
 * Warning for a route through a V4 pool whose hook is not on the allowlist: a hook runs its own code in the swap, and
 * the quote can differ from the fill. Shown in the route details and above the swap button. Renders nothing otherwise.
 */
export function XSwapUnlistedHookWarning({ legs }: { legs?: XSwapLeg[] }) {
  if (!xswapHasUnlistedHook(legs)) {
    return null
  }
  return <ErrorText data-testid="xswap-unlisted-hook-warning">{t('xswap.route.hookWarning')}</ErrorText>
}

/**
 * Note for an exact-output swap of the native token (x-swap-ui#133): the wallet sends `amountInMax` as `value`, and the
 * router refunds what the swap does not spend in the same tx. Shown above the swap button. Renders nothing otherwise.
 */
export function XSwapNativeRefundNote({
  quote,
  nativeSymbol,
}: {
  quote: Pick<XSwapQuote, 'type' | 'inputAmount' | 'amountInMax' | 'tokenIn'>
  nativeSymbol: string
}) {
  const value = xswapNativeRefundableInput(quote)
  if (value === undefined) {
    return null
  }
  return (
    <Muted data-testid="xswap-native-refund-note">
      {t('xswap.execute.nativeRefund', { amount: formatXSwapUnits(value, 18), symbol: nativeSymbol })}
    </Muted>
  )
}

/** Fee, tick spacing and hook of a V4 leg. A hookless pool shows no hook. */
function V4PoolDetail({ leg }: { leg: XSwapSwapLeg }) {
  const feeText = xswapV4FeeText(leg)
  const fee = xswapV4Fee(leg)
  const hook = xswapV4HookInfo(leg)
  return (
    <>
      {feeText && <Muted data-testid="xswap-route-leg-v4-fee">{feeText}</Muted>}
      {fee?.dynamic && <Muted>{t('xswap.route.leg.dynamicFeeNote')}</Muted>}
      {hook.status !== 'none' && hook.address && (
        <Title data-testid={`xswap-route-leg-hook-${hook.status}`}>
          <Muted>
            {t('xswap.route.leg.hook')} <AddressLink chainId={leg.chainId} address={hook.address} />
          </Muted>
          {hook.status === 'allowlisted' ? (
            <Badge $tone="success">{hook.name ?? t('xswap.route.leg.hookAllowlisted')}</Badge>
          ) : (
            <Badge $tone="critical">{t('xswap.route.leg.hookUnlisted')}</Badge>
          )}
        </Title>
      )}
    </>
  )
}

type XSwapBridgeLeg = Extract<XSwapLeg, { type: 'bridge' }>

/**
 * A bridge leg that starts and ends on the same chain is not a bridge: X-Gate mints the real USDT / USDC into its
 * OFTX (USDT → USDTX) or burns the OFTX for it (USDTX → USDT) there, 1:1.
 */
export function isXSwapSameChainBridge(leg: XSwapBridgeLeg): boolean {
  return leg.tokenInChainId === leg.tokenOutChainId
}

type XSwapConversion = 'mint' | 'burn' | 'convert'

/** Whether a same-chain conversion mints the OFTX (`USDT → USDTX`) or burns it (`USDTX → USDT`), by symbol. */
export function xswapConversionKind(tokenInSymbol: string, tokenOutSymbol: string): XSwapConversion {
  if (tokenOutSymbol === `${tokenInSymbol}X`) {
    return 'mint'
  }
  if (tokenInSymbol === `${tokenOutSymbol}X`) {
    return 'burn'
  }
  return 'convert'
}

const CONVERSION_TITLES: Record<XSwapConversion, () => string> = {
  mint: () => t('xswap.route.leg.mintTitle'),
  burn: () => t('xswap.route.leg.burnTitle'),
  convert: () => t('xswap.route.leg.convertTitle'),
}

/**
 * ` (min X)`, only when the minimum differs from the expected output. A zero minimum is not enforced (an earlier leg of
 * an xswap V4 route: only the route's last leg is), so it shows none.
 */
function minSuffix(expectedOut: string, minOut: string, formatted: string): string {
  const min = BigInt(minOut)
  return min === 0n || min === BigInt(expectedOut) ? '' : ` ${t('xswap.route.leg.min', { minOut: formatted })}`
}

/**
 * The route of a quote in execution order: each swap (chain, token path, venue) and the bridge between the chains
 * (provider, token in and out). A composite route reads e.g. swap on Sepolia, bridge to Arbitrum, swap on Arbitrum.
 * A same-chain bridge leg (an X-Gate 1:1 mint or burn) reads as that conversion, not as a bridge.
 */
export function XSwapRouteLegs({ legs, lookup: listLookup }: { legs: XSwapLeg[]; lookup: XSwapTokenLookup }) {
  const lookup = useXSwapLegTokenLookup(listLookup)
  const chainName = useXSwapChainName()
  const nativeSymbol = useXSwapNativeSymbol()
  const symbol = (chainId: number, address: string) => formatXSwapTokenSymbol(lookup, nativeSymbol, chainId, address)
  const amount = (chainId: number, address: string, value: string) =>
    formatXSwapTokenAmount(lookup, nativeSymbol, chainId, address, value)

  const swapBody = (leg: XSwapSwapLeg) => (
    <Body>
      <Title>
        <Badge>{t('xswap.route.leg.swapTitle')}</Badge>
        <ThemedText.BodySmall>
          {(leg.path?.tokens ?? [leg.tokenIn, leg.tokenOut]).map((token) => symbol(leg.chainId, token)).join(' → ')}
        </ThemedText.BodySmall>
      </Title>
      <Muted>
        {t('xswap.route.leg.swapDetail', {
          chain: chainName(leg.chainId),
          venue: xswapVenueName(leg.venue),
          amountIn: amount(leg.chainId, leg.tokenIn, leg.amountIn),
          amountOut: amount(leg.chainId, leg.tokenOut, leg.expectedOut),
        })}
        {minSuffix(leg.expectedOut, leg.minOut, amount(leg.chainId, leg.tokenOut, leg.minOut))}
      </Muted>
      {isXSwapV4Leg(leg) && <V4PoolDetail leg={leg} />}
    </Body>
  )

  const bridgeBody = (leg: XSwapBridgeLeg) => (
    <Body>
      <Title>
        <Badge $tone="accent">{t('xswap.route.leg.bridgeTitle')}</Badge>
        <ThemedText.BodySmall>
          {symbol(leg.tokenInChainId, leg.tokenIn)} → {symbol(leg.tokenOutChainId, leg.tokenOut)}
        </ThemedText.BodySmall>
      </Title>
      <Muted>
        {t('xswap.route.leg.bridgeDetail', {
          from: chainName(leg.tokenInChainId),
          to: chainName(leg.tokenOutChainId),
          provider: xswapProviderName(leg.provider),
          amountOut: amount(leg.tokenOutChainId, leg.tokenOut, leg.expectedOut),
        })}
        {minSuffix(leg.expectedOut, leg.minOut, amount(leg.tokenOutChainId, leg.tokenOut, leg.minOut))}
        {BigInt(leg.nativeFee || '0') > 0n &&
          ` · ${xswapNativeFeeLabel(leg.provider)} ${formatXSwapUnits(leg.nativeFee, 18)} ${nativeSymbol(leg.tokenInChainId)}`}
      </Muted>
    </Body>
  )

  const conversionBody = (leg: XSwapBridgeLeg, kind: XSwapConversion) => (
    <Body>
      <Title>
        <Badge $tone="accent">{CONVERSION_TITLES[kind]()}</Badge>
        <ThemedText.BodySmall>
          {symbol(leg.tokenInChainId, leg.tokenIn)} → {symbol(leg.tokenOutChainId, leg.tokenOut)}
        </ThemedText.BodySmall>
      </Title>
      <Muted>
        {t('xswap.route.leg.convertDetail', {
          chain: chainName(leg.tokenInChainId),
          provider: xswapProviderName(leg.provider),
          amountOut: amount(leg.tokenOutChainId, leg.tokenOut, leg.expectedOut),
        })}
        {minSuffix(leg.expectedOut, leg.minOut, amount(leg.tokenOutChainId, leg.tokenOut, leg.minOut))}
      </Muted>
    </Body>
  )

  return (
    <List data-testid="xswap-route-legs">
      {legs.map((leg, i) => {
        if (leg.type === 'swap') {
          return (
            <Item key={i} data-testid="xswap-route-leg-swap">
              <Index>{i + 1}.</Index>
              {swapBody(leg)}
            </Item>
          )
        }
        const kind = isXSwapSameChainBridge(leg)
          ? xswapConversionKind(symbol(leg.tokenInChainId, leg.tokenIn), symbol(leg.tokenOutChainId, leg.tokenOut))
          : undefined
        return (
          <Item key={i} data-testid={`xswap-route-leg-${kind ?? 'bridge'}`}>
            <Index>{i + 1}.</Index>
            {kind ? conversionBody(leg, kind) : bridgeBody(leg)}
          </Item>
        )
      })}
    </List>
  )
}
