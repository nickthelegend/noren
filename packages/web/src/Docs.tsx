// Docs (#/docs): how a merchant takes Noren payments, what each way to pay does, protection, gifts, the API and the
// real Base contracts underneath. Every endpoint here exists in packages/server (docs/API.md has the full table).
import { EXPLORER, MAINNET } from "./network";

const TOC: [string, string][] = [
  ["start", "Quickstart"], ["ways", "Four ways to pay"], ["sdk", "Accept a payment"], ["webhooks", "Webhooks"], ["protect", "Protection"],
  ["gifts", "Gifts"], ["agents", "Agents (x402, MCP)"], ["api", "API reference"], ["contracts", "Contracts on Base"], ["limits", "Limits"],
];

const API: [string, string, string][] = [
  ["POST", "/auth/siwe", "Sign in with Ethereum (Base, chain 8453); returns a 24-hour session token."],
  ["POST, GET", "/stores", "Create a store {name, payout} (registers its merchant account on Base) or list yours."],
  ["POST", "/merchants/:addr/invoices", "Create a payment link: amount in USDC, or {currency, fiatAmount} priced by Chainlink."],
  ["GET", "/invoices/:id", "Status, method (private, usdc, stocks, credit, protected, x402), timestamps and the paying tx."],
  ["GET", "/x402/invoices/:id", "x402 v2: answers 402 with USDC payment requirements; with a PAYMENT-SIGNATURE (EIP-3009) it settles and marks the invoice paid."],
  ["POST", "/invoices/:id/refund", "Refund to the buyer's private inbox."],
  ["GET, POST", "/merchants/:addr/webhooks", "List or add signed webhook endpoints; the secret is shown once."],
  ["POST", "/merchants/:addr/protect", "Publish NorenProtect terms {arbiter, windowSeconds, penaltyBps, bondMode}."],
  ["POST", "/merchants/:addr/protect/bond", "Stake USDC as the store's refund bond."],
  ["GET", "/pricing/quote", "A Chainlink fiat → USDC quote (EUR, GBP, CHF, CAD, AUD, MXN, BRL, SGD)."],
];

const CONTRACTS: [string, string, string][] = [
  ["USDC", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "What every merchant receives"],
  ["NVDAc (Coinbase tokenized NVIDIA, B20)", "0xb20000000000000000000078ee7ce2fE4908108C", "One of the eight stocks people pay with"],
  ["Chainlink · Coinbase NVDA feed", "0x04689a41629776563E6822F76f2e57D148d28513", "Prices the stock (24/5, closed-market haircut)"],
  ["1inch Aqua", "0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a", "Shared liquidity for Noren's makers"],
  ["Aave V3 Pool", "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5", "Where USDC gifts earn interest"],
  ["UMA Optimistic Oracle V3", "0x2aBf1Bd76655de80eDB3086114315Eec75AF500c", "An arbiter merchants can name"],
  ["Coinbase Verifications (EAS)", "0x2c7eE1E5f416dfF40054c27A62f7B357C4E8619C", "Verified Account / Country attestations"],
];

const Code = ({ children }: { children: string }) => <pre className="docs-code mono">{children}</pre>;

export function Docs() {
  return (
    <main className="docs">
      <aside className="docs-toc mono" aria-label="On this page">{TOC.map(([id, t]) => <a key={id} href={`#/docs`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }}>{t}</a>)}</aside>
      <article>
        <span className="docs-kicker mono">Noren docs</span>
        <h1>Stablecoins, stocks or credit — <em>privately.</em></h1>
        <p className="docs-lede">Noren is a payment provider for merchants on Base. Create a payment link; your customer pays with a Coinbase tokenized stock, USDC, or credit against their stocks, privately if they choose; you receive USDC and a signed webhook.</p>

        <h2 id="start">Quickstart</h2>
        <p>Everything runs locally against a fork of Base mainnet (real Base state, real Coinbase stocks and Chainlink feeds, test funds).</p>
        <Code>{"pnpm install\npnpm dev:all                    # Base fork, contracts, Noren server, shop\npnpm --filter @noren/web dev    # Noren Merchant, the app and the checkout on :5190"}</Code>
        <p>Then open <a href="#/dashboard/onboard">Noren Merchant</a>, sign in with your wallet, name your store and pick a payout address. Noren registers the store on Base and gives you API keys.</p>

        <h2 id="ways">Four ways to pay</h2>
        <dl className="docs-dl">
          <dt>Pay with stocks</dt><dd>The customer picks a Coinbase stock. Noren prices it with the Chainlink feed, a 1inch Aqua maker buys exactly enough, and USDC reaches your payout in the same transaction (NorenGateway). The method is <code>stocks</code>.</dd>
          <dt>Pay with USDC</dt><dd>A USDC transfer on Base to your payout; the server checks the receipt matches the invoice. The method is <code>usdc</code>.</dd>
          <dt>Pay on credit</dt><dd>The customer's credit line (backed by locked stock) pays you in full; they repay now or in 3 parts. The method is <code>credit</code>.</dd>
          <dt>Pay privately</dt><dd>A zero-knowledge proof made in the customer's browser spends from a Kohaku privacy pool; the payment has no payer field and your webhook never names one. The method is <code>private</code>.</dd>
        </dl>

        <h2 id="sdk">Accept a payment</h2>
        <Code>{'import { createNoren } from "@noren/core/merchant";\n\nconst noren = createNoren({ server, token, merchant });\nconst { invoice } = await noren.invoices.create({\n  amount: 7_500_000n,       // 7.50 USDC (6 decimals)\n  description: "Flat white",\n  expiresIn: 1800,\n});\n// send the customer to https://<your Noren host>/#/pay/{invoice.invoiceId}'}</Code>
        <p>For a price in another currency send <code>{"{ currency: \"EUR\", fiatAmount: 690n }"}</code>; Chainlink on Base locks the USDC quote until the link expires.</p>

        <h2 id="webhooks">Webhooks</h2>
        <p>Events: <code>invoice.created</code>, <code>invoice.bound</code>, <code>payment.succeeded</code>, <code>refund.succeeded</code>. Verify the signature against the raw body before you fulfil.</p>
        <Code>{'import { verifyWebhook } from "@noren/core/merchant";\n\nconst event = await verifyWebhook(rawBody, req.headers["noren-signature"], secret);\nif (event.type === "payment.succeeded") fulfil(event.data); // invoice, amount, tx. Never a payer.'}</Code>

        <h2 id="protect">Protection</h2>
        <p>Offer refunds in days. In <a href="#/dashboard/protection">Noren Merchant → Protection</a> publish your terms and stake a refund bond:</p>
        <ul>
          <li><b>Dispute window</b> (1 hour to 30 days): how long after paying a buyer can open a dispute.</li>
          <li><b>48 hours</b> for you to refund or contest, then <b>72 hours</b> for your named arbiter. Silence refunds the buyer, so a dispute ends within 5 days.</li>
          <li><b>Penalty</b> (up to 50%) paid to the buyer from your bond if you lose; your record (payments, disputes, refunds, losses) is public.</li>
          <li><b>Bond mode</b> pays you at once with the bond backing each refund; <b>escrow</b> pays you when the window closes.</li>
          <li><b>Arbiter</b>: any address, or Noren's adapter on UMA's Optimistic Oracle V3 (an undisputed assertion becomes the ruling; a disputed one falls back to the 72-hour refund).</li>
        </ul>
        <p>Buyers pay with protection from the Noren app, or through an invoice whose <code>ref</code> is the invoice id; the server marks it paid with method <code>protected</code>.</p>

        <h2 id="gifts">Gifts</h2>
        <p>NorenGifts holds a stock or USDC for someone else. USDC waits in Aave V3 on Base and earns interest; a stock keeps its dividends.</p>
        <ul>
          <li><b>Time-lock</b>: opens on a date. <b>Market-lock</b>: opens when a stock reaches a price on the Chainlink feed (a stale or paused feed never opens it).</li>
          <li><b>Group stocking</b>: anyone chips in USDC; on close the pot buys the stock through Noren's Aqua makers.</li>
          <li><b>Secret Santa</b>: one invite link, a draw fixed by a committed seed and a block hash, sealed picks, and one unwrap that buys every gift.</li>
          <li>Gift links carry a one-time key; the claimer signs for their own address, so a copied link can't redirect the gift.</li>
        </ul>

        <h2 id="agents">Agents (x402, MCP)</h2>
        <p>An AI agent can pay a Noren invoice without a wallet screen. <code>GET /x402/invoices/:id</code> answers <b>402</b> with a
          <code>PAYMENT-REQUIRED</code> header: USDC on Base (<code>eip155:8453</code>), the amount, the merchant's payout address and USDC's
          signing domain. The agent signs one EIP-3009 <code>TransferWithAuthorization</code> and sends it back in <code>PAYMENT-SIGNATURE</code>.
          Noren checks the signature, payee, amount, time window and nonce, settles the transfer on Base itself, marks the invoice paid
          (method <code>x402</code>) and fires your <code>payment.succeeded</code> webhook.</p>
        <Code>{`curl -i https://<your Noren server>/x402/invoices/<invoice id>   # -> 402 + PAYMENT-REQUIRED (base64 JSON)
# sign TransferWithAuthorization for exactly that amount and payee, then:
curl -H "PAYMENT-SIGNATURE: <base64 payload>" https://<your Noren server>/x402/invoices/<invoice id>   # -> 200 + PAYMENT-RESPONSE`}</Code>
        <p>Before they act, agents can also read Noren through its MCP server (<code>packages/stocks/mcp/noren-mcp.ts</code>, read-only): stock quotes
          from Chainlink and the makers, a merchant's protection terms and dispute record, a protected payment's deadlines, and whether a group
          pot's rules let a spend go out now or need approvals.</p>

        <h2 id="api">API reference</h2>
        <div className="docs-table-wrap"><table className="docs-table"><thead><tr><th>Method</th><th>Path</th><th>What it does</th></tr></thead><tbody>{API.map(([m, p, d]) => <tr key={p + m}><td className="mono">{m}</td><td className="mono">{p}</td><td>{d}</td></tr>)}</tbody></table></div>
        <p>Authenticated calls take <code>Authorization: Bearer &lt;session or sk_test key&gt;</code>. The full table is in the repository's <code>docs/API.md</code>.</p>

        <h2 id="contracts">Contracts on Base</h2>
        <div className="docs-table-wrap"><table className="docs-table"><thead><tr><th>Contract</th><th>Address</th><th>Role</th></tr></thead><tbody>{CONTRACTS.map(([n, a, r]) => <tr key={a}><td>{n}</td><td className="mono"><a href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer">{a.slice(0, 10)}…{a.slice(-6)}</a></td><td>{r}</td></tr>)}</tbody></table></div>
        <p>{MAINNET ? "Noren's own contracts are deployed on Base mainnet; their addresses are in the README." : "Noren's own contracts (NorenGateway, NorenCredit, NorenProtect, NorenGifts and the rest) run on a fork of Base mainnet in this build; the mainnet deploy is next."}</p>

        <h2 id="limits">Limits</h2>
        <ul>
          <li>Not offered to US persons; see <a href="#/legal/us">Not offered in the US</a>.</li>
          <li>Only “Pay privately” and “Pay later, privately” hide the payer. USDC, stock and credit payments are public on Base, and the checkout says so.</li>
          <li>Stock feeds hold Friday's close at weekends; Noren widens spreads and haircuts new credit while US markets are closed.</li>
          <li>The contracts are unaudited.</li>
        </ul>
      </article>
    </main>
  );
}
