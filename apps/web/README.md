# Uniswap Labs Web Interface

## Accessing the Uniswap Interface

To access the Uniswap Interface, use an IPFS gateway link from the
[latest release](https://github.com/Uniswap/uniswap-interface/releases/latest),
or visit [app.uniswap.org](https://app.uniswap.org).

## Running the interface locally

```bash
yarn
yarn web start
```

## x-swap API

On chains the x-swap API (`xswap-router-worker`) enables, the swap form reads its token list and quotes from the API.
Every other chain keeps the token lists and the client-side router. The API sends no CORS headers, so the browser calls
it through `/api/xswap`:

| Variable | Where | Value |
|---|---|---|
| `REACT_APP_XSWAP_API_URL` | build time, set per Vercel environment | `/api/xswap/v1`. Unset turns the API off on every chain. Production leaves it unset until the API serves mainnets; set it on Preview / stage. |
| `XSWAP_API_URL` | Vercel project | API origin the `api/xswap` function forwards to, e.g. `https://xswap-api.example.com`. |
| `XSWAP_API_PROXY_TARGET` | local dev | API origin `src/setupProxy.js` forwards `/api/xswap` to. |

Local development against an API on port 3001:

```bash
XSWAP_API_PROXY_TARGET=http://localhost:3001 REACT_APP_XSWAP_API_URL=/api/xswap/v1 yarn web start
```

Chains and tokens come from `GET /v1/chains` and `GET /v1/tokens`, so changing the API config changes the swap form
without a new release: a token or route class turned off is blocked on API chains, and a chain turned off falls back to
the token lists and the client-side router.

On API chains every swap is sent from the API's quote, same-chain (`local`) and cross-chain alike, and registered as an
order (`POST /v1/orders`) so it shows in the Activity tab. When a quote offers a Permit2 `permit` (ERC-20 input), the
wallet signs it instead of sending the `permit2-approve` tx, and `POST /v1/quote/:quoteId/permit` returns the deposit
built from the signature. Native input needs no approval.

### JOC sandbox (chain 1337)

The JOC sandbox is the development network with Uniswap V4 (x-gate-project/x-swap-ui#112). The app lists it only when
`REACT_APP_ENABLE_JOC_SANDBOX=true` is set at build time. No tracked env file sets it, so production and testnet builds
leave it out. Chain values (RPC `https://rpc-1.sandbox1.japanopenchain.org:8545/`, native JOC, WJOCT, test tokens XTA /
XTB / XTC) come from `deployments/1337.json` in x-gate-project/uniswap-v4-playground. The sandbox has no block explorer.

Run against a local x-swap API that serves chain 1337 (it needs `RPC_1337_PRIMARY` set):

```bash
REACT_APP_ENABLE_JOC_SANDBOX=true XSWAP_API_PROXY_TARGET=http://localhost:3001 REACT_APP_XSWAP_API_URL=/api/xswap/v1 yarn web start
```

Turn on "Show testnets" in the settings to see the chain in the chain selector.

### End-to-end tests

The x-swap flows are covered by a Playwright suite in [`e2e/`](./e2e/README.md). It runs against a stubbed API, a mock
wallet and stubbed chain RPCs, so it needs no network or funds:

```bash
yarn web e2e:install # once
yarn web e2e
```

## Builds

| Command | Used by | Env files, first wins |
|---|---|---|
| `yarn build`, `yarn build:production` | Vercel (Preview and Production) | Vercel project env, `.env.production`, `.env` |
| `yarn build:testnet` | testnet VM, served by the nginx gateway | `.env.testnet`, `.env`, then the rest as for `yarn build` |

`.env.production` points the Uniswap backend (`REACT_APP_AWS_API_ENDPOINT`, `REACT_APP_UNISWAP_BASE_API_URL`,
`REACT_APP_UNISWAP_GATEWAY_DNS`) at the same-origin proxies in `api/uniswap`. Only Vercel serves those functions, so
`.env.testnet` points the testnet build at the Uniswap gateway directly and also sets the x-swap API and RPC values the
testnet needs. An untracked `.env.local` overrides `.env.production` in `yarn build`, so do not keep one in a checkout
you build for Vercel.

## App RPC

The app reads each chain from the `appOnly` RPCs in `packages/uniswap/src/constants/chains.ts`, most of which need
`REACT_APP_INFURA_KEY`. To read from another RPC instead, set a URL with a `{chainId}` placeholder at build time:

| Variable | Where | Value |
|---|---|---|
| `REACT_APP_RPC_URL_TEMPLATE` | build time | e.g. `https://api.gu.net/v1/json-rpc/evm/{chainId}`. Tried before the chain's own RPCs, which stay as fallbacks. Unset keeps the chain's own RPCs alone. |

The RPC's origin must be allowed by `connect-src` in `public/csp.json`.

## Translations

To get translations to work you'll need to set up 1Password, and then:

```
eval $(op signin)
```

Sign into 1Password, then:

```
yarn mobile env:local:download
```

Which downs a `.env.defaults.local` file at the root. Finally:

```
yarn web i18n:download
```

Which will download the translations to `./apps/web/src/i18n/locales/translations`.

## Accessing Uniswap V2

The Uniswap Interface supports swapping, adding liquidity, removing liquidity and migrating liquidity for Uniswap protocol V2.

- Swap on Uniswap V2: <https://app.uniswap.org/swap?use=v2>
- View V2 liquidity: <https://app.uniswap.org/pools/v2>
- Add V2 liquidity: <https://app.uniswap.org/add/v2>
- Migrate V2 liquidity to V3: <https://app.uniswap.org/migrate/v2>

## Accessing Uniswap V1

The Uniswap V1 interface for mainnet and testnets is accessible via IPFS gateways
linked from the [v1.0.0 release](https://github.com/Uniswap/uniswap-interface/releases/tag/v1.0.0).
