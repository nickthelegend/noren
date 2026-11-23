// Legal pages (#/legal/terms, #/legal/privacy, #/legal/us). Plain statements of how Noren works today: open-source
// software, test mode on a fork of Base until a mainnet deploy, no custody by Noren, not offered in the US. Nothing here
// claims a company, licence or audit that doesn't exist.
import type { ReactNode } from "react";

export type LegalPage = "terms" | "privacy" | "us";

const UPDATED = "November 23, 2026";

const PAGES: Record<LegalPage, { title: string; lede: string; body: ReactNode }> = {
  terms: {
    title: "Terms of use",
    lede: "Noren is open-source software (MIT licence) for taking payments in stablecoins, Coinbase tokenized stocks or credit against them, privately. Using it means you accept these terms.",
    body: (
      <>
        <h2>What Noren is</h2>
        <p>Noren is a set of smart contracts on Base, a merchant server, a web app, Noren Merchant and a mobile app. Payments, credit lines, disputes and gifts are transactions you sign from your own wallet. Noren never holds your keys or your funds.</p>
        <h2>Test mode</h2>
        <p>Until Noren is deployed on Base mainnet, every Noren surface runs on a fork of Base mainnet: real Base contracts and prices, test funds only. Nothing you do in test mode moves real money, and test balances have no value.</p>
        <h2>Who can use it</h2>
        <p>Noren is not offered to US persons or to anyone using it from the United States. See <a href="#/legal/us">Not offered in the US</a>. You must also be allowed to use tokenized stocks and stablecoins where you live.</p>
        <h2>Your responsibilities</h2>
        <ul>
          <li>You keep your wallet and its keys safe. A lost key can't be recovered by Noren.</li>
          <li>Paying with a stock sells part of it at the Chainlink price through a 1inch Aqua maker. Credit against stocks can be partly liquidated if the stock falls far enough.</li>
          <li>Paying with USDC, stocks or credit is public on Base. Only “Pay privately” and “Pay later, privately” hide you from the shop.</li>
        </ul>
        <h2>Protected payments</h2>
        <p>When a merchant offers Noren protection, its terms are on-chain: a dispute window, 48 hours for the merchant to refund or answer, 72 hours for its named arbiter, and a penalty from its bond if it loses. Silence refunds the buyer. Noren doesn't decide disputes; the contract and the merchant's arbiter do.</p>
        <h2>No warranty</h2>
        <p>Noren is provided “as is”, without warranty of any kind, under the MIT licence. The contracts are unaudited. Use them at your own risk.</p>
        <h2>Changes</h2>
        <p>These terms can change; the date below shows the latest version.</p>
      </>
    ),
  },
  privacy: {
    title: "Privacy notice",
    lede: "Noren is built so that a shop doesn't have to learn who paid. This is what Noren itself stores, and what stays with you.",
    body: (
      <>
        <h2>On your device</h2>
        <p>Your wallet keys (in the phone's secure storage, or in your browser for the web app), the secrets behind private payments, and dispute evidence text stay on your device. Only a hash of your evidence goes on-chain.</p>
        <h2>On the Noren server</h2>
        <p>For merchants: the store's name and wallet address, its invoices and payment links, webhook settings and API keys (a secret is shown once). For a payment: the invoice and the transaction that paid it. A private payment is recorded as “private”, without the payer.</p>
        <h2>On Base</h2>
        <p>Everything sent to Base is public: payments with USDC, stocks or credit, credit lines, disputes, merchant records and gifts. Private payments show the privacy pool, not you.</p>
        <h2>Region check</h2>
        <p>To keep Noren out of the US, the site asks the hosting proxy for your country and asks you to confirm you are not a US person. Your confirmation is kept in your browser.</p>
        <h2>Sign-in</h2>
        <p>If email sign-in is enabled, it is run by Privy, which handles your email under its own privacy policy.</p>
        <h2>What Noren doesn't do</h2>
        <p>Noren has no ads, no trackers and no analytics on its pages, and doesn't sell data.</p>
      </>
    ),
  },
  us: {
    title: "Not offered in the US",
    lede: "Coinbase tokenized stocks are not offered to US persons, so Noren is not available to people who live in, or are citizens or residents of, the United States, or who use it from there.",
    body: (
      <>
        <h2>How Noren enforces it</h2>
        <ul>
          <li>Visitors the hosting proxy locates in the US are refused before the app, the checkout or Noren Merchant loads.</li>
          <li>Everyone else confirms once that they are not a US person or resident.</li>
          <li>The Noren server refuses a wallet whose Coinbase Verified Country attestation says US.</li>
        </ul>
        <p>If you are a US person, please don't use Noren.</p>
      </>
    ),
  },
};

export function Legal({ page }: { page: LegalPage }) {
  const p = PAGES[page];
  return (
    <main className="legal">
      <nav className="legal-tabs mono" aria-label="Legal pages">
        {(Object.keys(PAGES) as LegalPage[]).map((k) => (
          <a key={k} href={`#/legal/${k}`} aria-current={k === page ? "page" : undefined}>{PAGES[k].title}</a>
        ))}
      </nav>
      <h1>{p.title}</h1>
      <p className="legal-lede">{p.lede}</p>
      {p.body}
      <p className="legal-date mono">Last updated {UPDATED}</p>
    </main>
  );
}
