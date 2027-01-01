import { defineChain, type Address, type Chain } from "viem";

export type ChainKey = "base-sepolia" | "arbitrum-sepolia";

export type TokenConfig = {
  symbol: string;
  name: string;
  address: Address;
  decimals: number;
};

export type AppChain = {
  key: ChainKey;
  chainId: number;
  name: string;
  /** Short label for tight UI. */
  shortName: string;
  chain: Chain;
  rpcUrl: string;
  explorerUrl: string;
  blockscoutApi: string;
  nativeCurrency: { symbol: string; decimals: number };
  tokens: TokenConfig[];
  /** Uniswap v3 deployment used by the swap screen. Testnet addresses only. */
  swap: {
    router: Address;
    quoter: Address;
    weth: Address;
    feeTiers: readonly number[];
  };
};

/**
 * Chains are declared here and nowhere else. Only testnets belong in this
 * file — the app is not built to be pointed at mainnet by flipping a flag.
 *
 * They are defined locally rather than imported from `viem/chains` so the
 * server bundle does not pull every chain definition viem ships.
 */
const baseSepolia = defineChain({
  id: 84532,
  name: "Base Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://sepolia.base.org"] },
  },
  blockExplorers: {
    default: { name: "Basescan", url: "https://sepolia.basescan.org" },
  },
  testnet: true,
});

const arbitrumSepolia = defineChain({
  id: 421614,
  name: "Arbitrum Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://sepolia-rollup.arbitrum.io/rpc"] },
  },
  blockExplorers: {
    default: { name: "Arbiscan", url: "https://sepolia.arbiscan.io" },
  },
  testnet: true,
});

const baseSepoliaRpc =
  process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL ?? baseSepolia.rpcUrls.default.http[0];
const arbitrumSepoliaRpc =
  process.env.NEXT_PUBLIC_ARBITRUM_SEPOLIA_RPC_URL ??
  arbitrumSepolia.rpcUrls.default.http[0];

export const CHAINS: Record<ChainKey, AppChain> = {
  "base-sepolia": {
    key: "base-sepolia",
    chainId: baseSepolia.id,
    name: "Base Sepolia",
    shortName: "Base",
    chain: baseSepolia,
    rpcUrl: baseSepoliaRpc,
    explorerUrl: "https://sepolia.basescan.org",
    blockscoutApi: "https://base-sepolia.blockscout.com/api/v2",
    nativeCurrency: { symbol: "ETH", decimals: 18 },
    tokens: [
      {
        symbol: "USDC",
        name: "USD Coin (testnet)",
        address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
        decimals: 6,
      },
    ],
    swap: {
      router: "0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4",
      quoter: "0xC5290058841028F1614F3A6F0F5816cAd0df5E27",
      weth: "0x4200000000000000000000000000000000000006",
      feeTiers: [500, 3000, 10000],
    },
  },
  "arbitrum-sepolia": {
    key: "arbitrum-sepolia",
    chainId: arbitrumSepolia.id,
    name: "Arbitrum Sepolia",
    shortName: "Arbitrum",
    chain: arbitrumSepolia,
    rpcUrl: arbitrumSepoliaRpc,
    explorerUrl: "https://sepolia.arbiscan.io",
    blockscoutApi: "https://arbitrum-sepolia.blockscout.com/api/v2",
    nativeCurrency: { symbol: "ETH", decimals: 18 },
    tokens: [
      {
        symbol: "USDC",
        name: "USD Coin (testnet)",
        address: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
        decimals: 6,
      },
    ],
    swap: {
      router: "0x101F443B4d1b059569D643917553c771E1b9663E",
      quoter: "0x2779a0CC1c3e0E44D2542EC3e79e3864Ae93Ef0B",
      weth: "0x980B62Da83eFf3D4576C647993b0c1D7faf17c73",
      feeTiers: [500, 3000, 10000],
    },
  },
};

export const CHAIN_KEYS = Object.keys(CHAINS) as ChainKey[];

export const CHAIN_LIST: AppChain[] = CHAIN_KEYS.map((key) => CHAINS[key]);

export function isChainKey(value: string): value is ChainKey {
  return Object.prototype.hasOwnProperty.call(CHAINS, value);
}

export function chainKeyFromId(chainId: number): ChainKey | null {
  const match = CHAIN_KEYS.find((key) => CHAINS[key].chainId === chainId);
  return match ?? null;
}
