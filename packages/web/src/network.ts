/**
 * The one network the app talks to: Base. In dev it is a local fork of Base mainnet (pnpm dev:all, base-anvil), with
 * real Coinbase tokenized stocks, USDC, Chainlink feeds and 1inch Aqua. A hosted build runs against the Noren server it
 * is built for (VITE_NOREN_API), on Base mainnet or on a Base fork node that server names; /config says which.
 */
export type Net = "fork";
/** Hosted mode (VITE_NOREN_HOSTED=1): the app always runs against the Noren server it is built for (VITE_NOREN_API). */
export const HOSTED = import.meta.env.VITE_NOREN_HOSTED === "1" || import.meta.env.VITE_NOREN_HOSTED === "true";
/** VITE_NOREN_NETWORK=mainnet (or VITE_NOREN_MAINNET=1): a hosted build whose server runs on Base mainnet (real funds); no test
 * faucets are shown. Otherwise the network is a fork of Base mainnet. */
export const MAINNET = import.meta.env.VITE_NOREN_NETWORK === "mainnet" || import.meta.env.VITE_NOREN_MAINNET === "1" || import.meta.env.VITE_NOREN_MAINNET === "true";
/** How the UI names the network: Base mainnet, or a fork of it (never "mainnet" for a fork). */
export const NET_LABEL = MAINNET ? "Base" : "Base · mainnet fork";
export const EXPLORER = "https://basescan.org";
/** Explorer links only mean something on Base mainnet; a fork's transactions open on the app's own #/tx page. */
export const txUrl = (h: string) => (MAINNET ? `${EXPLORER}/tx/${h}` : `#/tx/base/${h}`);
export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;
