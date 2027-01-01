# L2 Wallet — testnet preview

Self-custody L2 wallet preview with an Ambire-style shell: a read-only portfolio,
a send flow that simulates every transaction before the wallet is asked to sign,
a testnet faucet panel, a token swap and a read-only Hyperliquid card.

**Testnet only.** No keys are created, imported, stored or transmitted by this
app. It has not been security reviewed. Do not point it at real funds.

## Run it

```bash
npm install
cp .env.example .env.local   # optional, see below
npm run dev                  # http://localhost:3000
```

`npm run build` runs the full type check and production build.

Environment (all optional):

| Variable | Why |
| --- | --- |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | Enables the WalletConnect connector (QR / mobile wallets). Without it only EIP-6963 injected wallets are offered. |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` | Your own RPC for Base Sepolia. Defaults to the public `sepolia.base.org`. |
| `NEXT_PUBLIC_ARBITRUM_SEPOLIA_RPC_URL` | Same for Arbitrum Sepolia. |
| `BLOCKSCOUT_BASE_SEPOLIA_API_URL` | Override the Blockscout v2 API base used for history. |
| `BLOCKSCOUT_ARBITRUM_SEPOLIA_API_URL` | Same for Arbitrum Sepolia. |

RPC overrides are `NEXT_PUBLIC_*` because the send flow builds and simulates the
transaction in the browser, where the wallet is.

## What is implemented

**Portfolio** (`/`)

- Connect an existing wallet (injected via EIP-6963, WalletConnect when a
  project id is set).
- Native + ERC-20 (testnet USDC) balances on Base Sepolia (84532) and
  Arbitrum Sepolia (421614), read server-side in `app/api/portfolio`.
- Recent activity per chain from a Blockscout indexer (`lib/history.ts`),
  native transactions merged with ERC-20 transfers and de-duplicated by hash.
- A read-only Hyperliquid card (`lib/hyperliquid.ts`, `/api/hyperliquid`). It
  reads the public info API only: no orders, no deposits, no withdrawals and no
  signing. Any address can be pinned with the card's Track field.
- No signature is requested anywhere on this page.

**Send with simulation** (`/send`)

`lib/send.ts` runs, in order:

1. Recipient validation — length/hex, then EIP-55 checksum. A bad mixed-case
   checksum is reported with the canonical address instead of being normalised
   silently. Zero address, self-sends and contract recipients are flagged.
2. Amount parsing with the asset's own decimals (`parseUnits`), rejecting
   zero, negative and over-precise input.
3. Call construction: `{ to, value }` for native, `transfer(address,uint256)`
   calldata against the token for ERC-20. The token contract is checked for code
   on that chain.
4. Dry run with `eth_call` against current state. A revert stops the flow and
   surfaces the revert reason.
5. Gas estimate plus `eth_feeHistory`-based EIP-1559 fees; worst-case fee is
   `gas × maxFeePerGas`.
6. Affordability: native balance vs amount + fee, and token balance vs amount.
7. Balance deltas for you, for the recipient, and the fee.

The signature covers the **exact** `{ to, value, data }` that was simulated.
Editing the chain, asset, recipient or amount throws the dry run away and
disables signing again.

**Swap** (`/swap`)

- Uniswap v3 pools on the testnet chains in `lib/chains.ts`, 0.5% slippage.
- Exact-amount USDC approval when the allowance is too low, then the swap.
- Quote and route are read from the testnet Quoter before anything is signed.

**Faucet**

- Real fiat on-ramps do not exist on testnet, so the Buy area is a faucet panel
  with links to testnet ETH and USDC sources.

## What is deliberately not here

- No private keys, seed phrases, encrypted backups or server-side signing. That
  is the Phase 2 work (smart account + passkey).
- No ERC-4337 account, bundler or paymaster. Nothing here is sponsored; the
  connected wallet pays its own gas.
- No Hyperliquid trading or transfers.
- No mainnet. `lib/chains.ts` is the single place chains are declared, and it
  only contains testnets on purpose.

## Before this touches real money

- Move the RPCs to a provider with an API key kept server-side, and proxy the
  browser's read calls if you care about privacy (today the browser talks to the
  public RPC directly during simulation).
- Simulation is a defence against reverts and against trusting a dapp's summary.
  It is not a guarantee: state can change between dry run and inclusion, and it
  says nothing about whether the recipient is honest.
- Phase 2/3 adds real contract risk (account implementation, paymaster). Budget
  an audit before any paymaster holds a deposit.
