import { createConfig, http } from "wagmi";
import { injected, walletConnect } from "wagmi/connectors";
import { CHAINS } from "./chains";

const baseSepolia = CHAINS["base-sepolia"];
const arbitrumSepolia = CHAINS["arbitrum-sepolia"];

const walletConnectProjectId =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim();

/**
 * WalletConnect needs a project id at build time. When it is missing we simply
 * do not register the connector, so the app still runs with browser wallets.
 */
export const hasWalletConnect = Boolean(walletConnectProjectId);

export const supportedChains = [
  baseSepolia.chain,
  arbitrumSepolia.chain,
] as const;

export const wagmiConfig = createConfig({
  chains: supportedChains,
  connectors: [
    injected({ shimDisconnect: true }),
    ...(walletConnectProjectId
      ? [
          walletConnect({
            projectId: walletConnectProjectId,
            showQrModal: true,
            metadata: {
              name: "L2 Wallet (testnet)",
              description:
                "Self-custody L2 wallet — testnet preview. No keys are held by this app.",
              url: "https://localhost",
              icons: [],
            },
          }),
        ]
      : []),
  ],
  transports: {
    84532: http(baseSepolia.rpcUrl),
    421614: http(arbitrumSepolia.rpcUrl),
  },
  ssr: true,
});

export type WagmiConfig = typeof wagmiConfig;
