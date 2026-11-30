import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { HOSTED, MAINNET } from "./network";
import { Landing } from "./Landing";
import { Dashboard } from "./Dashboard";
import { Checkout } from "./Checkout";
import { NorenApp } from "./app/NorenApp";
import { TxPage } from "./tx";
import { Legal } from "./Legal";
import { Docs } from "./Docs";
import { Icon, Logo, useRoute } from "./ui";
import { SERVER } from "./api";
import { PRIVY_APP_ID } from "./signer";

// Privy (sign-in + embedded wallet) loads only on the product surfaces, and only when VITE_PRIVY_APP_ID is set.
const NorenPrivy = lazy(() => import("./privy"));
const WithPrivy = ({ children }: { children: ReactNode }) => (PRIVY_APP_ID ? <Suspense fallback={<div className="boot" aria-busy="true" />}><NorenPrivy>{children}</NorenPrivy></Suspense> : <>{children}</>);

export function App() {
  const route = useRoute();
  if (route.page === "dashboard") return <RegionGate><WithPrivy><Dashboard tab={route.tab} sub={route.sub} /></WithPrivy></RegionGate>;
  // Keyed by the whole hash so an app handoff (#/pay/<id>?m=usdc) always starts on the chosen method.
  if (route.page === "pay") return <RegionGate><WithPrivy><Checkout key={location.hash} id={route.id} /></WithPrivy></RegionGate>;
  if (route.page === "app") return <RegionGate><WithPrivy><NorenApp /></WithPrivy></RegionGate>;
  if (route.page === "tx") return <TxPage chain={route.chain} hash={route.hash} />;
  if (route.page === "legal") return <Site solid><Legal page={route.doc} /></Site>;
  if (route.page === "docs") return <Site solid><Docs /></Site>;
  if (route.page === "notfound") return <Site solid><NotFound /></Site>;
  return <Site><Landing /></Site>;
}

function Site({ children, solid = false }: { children: ReactNode; solid?: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const on = () => setScrolled(scrollY > 24); on(); addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on); }, []);
  return (
    <div className="site">
      <header className={`site-nav ${scrolled || solid ? "solid" : ""}`}>
        <a className="site-brand" href="#/"><Logo /><span>Noren</span></a>
        <nav className="mono">
          <a href="#/" className="hide-s">Home</a>
          <a href="#/docs" className="hide-s">Docs</a>
          <a href="#/app" className="hide-s">Noren app</a>
          <a href="#/dashboard">Noren Merchant</a>
          <a href="https://github.com/nickthelegend/noren" target="_blank" rel="noreferrer" className="hide-s">GitHub</a>
        </nav>
        <a className="lx-btn light sm" href="#/dashboard">Start <Icon.arrow /></a>
      </header>
      {children}
      <footer className="site-foot">
        <div className="site-brand"><Logo /><span>Noren</span></div>
        <p>Stablecoins, stocks or credit — privately. Payments for merchants on Base: Coinbase tokenized stocks at the Chainlink price, credit against stocks, and private payments built on the Ethereum Foundation's Kohaku and 0xbow's Privacy Pools. MIT licensed.</p>
        <nav className="site-legal mono" aria-label="Legal"><a href="#/legal/terms">Terms</a><a href="#/legal/privacy">Privacy</a><a href="#/legal/us">Not offered in the US</a></nav>
        <p className="faint">{MAINNET ? "Base mainnet · real funds." : HOSTED ? "Test mode: a fork of Base mainnet. No real funds." : "Test mode: a local fork of Base mainnet. No real money moves."}</p>
      </footer>
    </div>
  );
}

function NotFound() {
  return (
    <main className="legal nf">
      <img src="/art/gifts/empty-gifts.webp" alt="An open, empty gift box" width={160} height={160} />
      <h1>This page isn't here.</h1>
      <p className="legal-lede">The link may be old, or mistyped. Everything Noren does starts from one of these:</p>
      <nav className="nf-links"><a className="lx-btn dark" href="#/">Home</a><a className="lx-btn dark" href="#/app">Noren app</a><a className="lx-btn dark" href="#/dashboard">Noren Merchant</a><a className="lx-btn dark" href="#/docs">Docs</a></nav>
    </main>
  );
}

const NOT_US_KEY = "noren.notUS.v1";
/**
 * Noren does not serve US users (Base Stocks Maxxing eligibility; Coinbase tokenized stocks are not offered to US
 * persons). Before the app, the checkout or Noren Merchant: (1) a visitor the hosting proxy geolocates to the US
 * (/geo) is refused; (2) everyone else confirms once that they are not a US person or resident. The Noren server also
 * refuses a wallet whose Coinbase Verified Country is US.
 */
function RegionGate({ children }: { children: ReactNode }) {
  const [country, setCountry] = useState<string | null | undefined>(undefined);
  const [ok, setOk] = useState(() => { try { return localStorage.getItem(NOT_US_KEY) === "1"; } catch { return false; } });
  const [check, setCheck] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetch(`${SERVER}/geo`, { signal: AbortSignal.timeout(8000) })
      .then(async (r) => r.ok ? (await r.json()).country : null)
      .then((value) => {
        if (active) setCountry(typeof value === "string" && /^[A-Z]{2}$/.test(value) && value !== "XX" ? value : null);
      })
      .catch(() => { if (active) setCountry(null); });
    return () => { active = false; };
  }, [attempt]);
  if (country === "US") return (
    <div className="gate"><div className="gate-card"><Logo /><h1>Noren isn't available in the United States</h1><p>Paying with or borrowing against tokenized stocks isn't offered to people in the US. Nothing was sent or stored.</p><a className="gate-btn" href="#/">Back to the site</a></div></div>
  );
  if (country === undefined) return <div className="boot" aria-busy="true" aria-label="Checking region" />;
  if ((HOSTED || MAINNET) && !country) return (
    <div className="gate"><div className="gate-card"><Logo /><h1>Region check unavailable</h1>
      <p>Setup required. Noren needs a country from its hosting provider before checkout can open.</p>
      <button className="gate-btn" onClick={() => { setCountry(undefined); setAttempt((n) => n + 1); }}>Check again</button>
      <a className="faint" href="#/">Back to the site</a>
    </div></div>
  );
  if (ok) return <>{children}</>;
  return (
    <div className="gate"><div className="gate-card">
      <Logo />
      <h1>Before you continue</h1>
      <p>Noren lets you pay with Coinbase tokenized stocks and borrow against them. These are not offered to US persons, so Noren is not available to people who live in, or are citizens or residents of, the United States.</p>
      <label className="gate-check"><input type="checkbox" checked={check} onChange={(e) => setCheck(e.target.checked)} /> I am not a US person or resident, and I'm not using Noren from the United States.</label>
      <button className="gate-btn" disabled={!check} onClick={() => { try { localStorage.setItem(NOT_US_KEY, "1"); } catch { /* this tab only */ } setOk(true); }}>Continue</button>
      <a className="faint" href="#/">Back to the site</a>
    </div></div>
  );
}

