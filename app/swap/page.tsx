import { SwapFlow } from "@/components/SwapFlow";
import { CHAINS, CHAIN_KEYS } from "@/lib/chains";

export default function SwapPage() {
  return (
    <div className="page">
      <header className="page-head">
        <p className="kicker">Testnet · Uniswap v3</p>
        <h1>Swap, after a dry run.</h1>
        <p className="lede">
          ETH and test USDC trade in real Uniswap v3 pools on both testnets. The
          quote is read from the pool, the router call is dry run against current
          state, and the wallet signs exactly the bytes you saw.
        </p>
      </header>

      <SwapFlow />

      <section className="panel pipeline">
        <h2 className="section-label">What happens when you swap</h2>
        <ol className="steps">
          <li>
            <h3>Quote every pool</h3>
            <p className="tiny muted">
              The app asks the QuoterV2 contract for all three fee tiers and
              keeps the best output. A tier with no pool is skipped.
            </p>
          </li>
          <li>
            <h3>Set your floor</h3>
            <p className="tiny muted">
              The minimum you accept is the quote minus 0.5%. If the pool moves
              further than that before inclusion, the swap reverts instead of
              filling at a worse price.
            </p>
          </li>
          <li>
            <h3>Dry run the route</h3>
            <p className="tiny muted">
              ETH going in becomes WETH inside the router, USDC going out is
              unwrapped from WETH back to ETH. The whole route is one call and is
              simulated as written.
            </p>
          </li>
          <li>
            <h3>Approve once, for the exact amount</h3>
            <p className="tiny muted">
              Selling USDC needs an approval to the router. The app asks for the
              amount of this swap only, never an unlimited allowance.
            </p>
          </li>
          <li>
            <h3>Sign the same bytes</h3>
            <p className="tiny muted">
              Editing the amount, the direction or the network discards the dry
              run and shows the Sign button as disabled again.
            </p>
          </li>
        </ol>
        <p className="tiny muted pipeline-note">
          Router addresses:{" "}
          {CHAIN_KEYS.map((key, index) => (
            <span key={key}>
              {index > 0 ? " · " : ""}
              {CHAINS[key].shortName} {CHAINS[key].swap.router}
            </span>
          ))}
          . This app takes no fee, so the whole 0.5% guard is yours. Liquidity is
          testnet liquidity: prices are not market prices, and a large swap can
          move them far.
        </p>
      </section>
    </div>
  );
}
