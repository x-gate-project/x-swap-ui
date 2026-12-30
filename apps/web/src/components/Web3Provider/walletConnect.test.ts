import { WC_PARAMS } from 'components/Web3Provider/walletConnect'

jest.mock('wagmi/connectors', () => ({ walletConnect: jest.fn() }))

describe('WC_PARAMS', () => {
  it('identifies the app as X-Swap on the current origin', () => {
    expect(WC_PARAMS.metadata).toEqual({
      name: 'X-Swap',
      description: 'X-Swap Interface',
      url: window.location.origin,
      icons: [`${window.location.origin}/images/192x192_App_Icon.png`],
    })
  })
})
