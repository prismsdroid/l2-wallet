import { FaucetPanel } from "@/components/FaucetPanel";
import { SendFlow } from "@/components/SendFlow";

const steps = [
  {
    title: "Validate the recipient",
    body: "Length and hex are checked, then EIP-55. A mixed-case address with a broken checksum is treated as a typo, not silently normalised.",
  },
  {
    title: "Build the exact call",
    body: "A native transfer is { to, value }. A token transfer is calldata against the token contract with value 0. Nothing is inferred later.",
  },
  {
    title: "Dry run it",
    body: "eth_call executes the transaction against current state. A revert stops the flow here, with the revert reason.",
  },
  {
    title: "Price the gas",
    body: "Gas is estimated, fees come from the chain's current EIP-1559 values, and the worst case is gas × maxFeePerGas.",
  },
  {
    title: "Show the deltas",
    body: "You see your own balance changes, the recipient's, and the fee — computed from the call above, not from anything a dapp supplied.",
  },
  {
    title: "Sign the same bytes",
    body: "The signature covers the call that was simulated. Change a field and the dry run is thrown away.",
  },
];

export default function SendPage() {
  return (
    <div className="page">
      <header className="page-head">
        <p className="kicker">Phase 1 · testnet</p>
        <h1>Send, after a dry run.</h1>
        <p className="lede">
          Every send is simulated before your wallet is asked to sign. The
          simulation runs the real transaction against current chain state and
          shows the balance changes it produces.
        </p>
      </header>

      <SendFlow />

      <FaucetPanel />

      <section className="panel pipeline">
        <h2 className="section-label">What the dry run actually does</h2>
        <ol className="steps">
          {steps.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p className="tiny muted">{step.body}</p>
            </li>
          ))}
        </ol>
        <p className="tiny muted pipeline-note">
          A simulation is a defence against reverts and against being tricked by
          a dapp&apos;s own summary. It is not a guarantee: state can change
          between the dry run and inclusion, and it says nothing about whether
          the recipient is honest. Address checksum and chain ID still matter.
        </p>
      </section>
    </div>
  );
}
