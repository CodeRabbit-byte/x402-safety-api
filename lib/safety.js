// Aggregates public on-chain safety sources into a single normalized verdict.
// MVP sources (both free, no key): GoPlus Security + honeypot.is.
// The value you add is aggregation + a normalized 0-100 risk score + one clean
// answer an agent can act on in a single paid call.

const GOPLUS_BASE = "https://api.gopluslabs.io/api/v1";
const HONEYPOT = "https://api.honeypot.is/v2/IsHoneypot";
const BASE_CHAIN_ID = "8453"; // Base mainnet

export function isAddress(value) {
  return typeof value === "string" && /^0x[a-fA-F0-9]{40}$/.test(value);
}

// GoPlus returns tax as a decimal string, e.g. "0.05" => 5%.
function pctFromDecimal(v) {
  if (v == null || v === "") return null;
  const n = parseFloat(v);
  if (Number.isNaN(n)) return null;
  return Math.round(n * 100 * 100) / 100;
}

async function fetchJson(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null; // source down / timed out -> treat as missing, don't crash
  }
}

// ---- Token safety: is this token safe to buy/hold? -------------------------
export async function checkToken(address) {
  const addr = address.toLowerCase();
  const reasons = [];
  let risk = 0;

  const [gpRaw, hp] = await Promise.all([
    fetchJson(`${GOPLUS_BASE}/token_security/${BASE_CHAIN_ID}?contract_addresses=${addr}`),
    fetchJson(`${HONEYPOT}?address=${addr}&chainID=${BASE_CHAIN_ID}`),
  ]);
  const gp = gpRaw?.result?.[addr] ?? null;

  if (!gp && !hp) {
    return {
      address: addr,
      chain: "base",
      verdict: "UNKNOWN",
      riskScore: null,
      reasons: ["Could not retrieve data from any safety source. Treat with caution."],
      sources: [],
    };
  }

  // honeypot.is simulationResult taxes are already percentages; GoPlus are decimals.
  const buyTax = pctFromDecimal(gp?.buy_tax) ?? hp?.simulationResult?.buyTax ?? null;
  const sellTax = pctFromDecimal(gp?.sell_tax) ?? hp?.simulationResult?.sellTax ?? null;
  const isHoneypot =
    gp?.is_honeypot === "1" || hp?.honeypotResult?.isHoneypot === true;

  if (isHoneypot) {
    risk += 60;
    reasons.push("Flagged as a HONEYPOT — you may be unable to sell after buying.");
  }
  if (sellTax != null && sellTax >= 30) {
    risk += 40;
    reasons.push(`Extreme sell tax (~${sellTax}%).`);
  } else if (sellTax != null && sellTax >= 10) {
    risk += 20;
    reasons.push(`High sell tax (~${sellTax}%).`);
  }
  if (buyTax != null && buyTax >= 10) {
    risk += 10;
    reasons.push(`High buy tax (~${buyTax}%).`);
  }
  if (gp?.is_open_source === "0") {
    risk += 15;
    reasons.push("Contract source is NOT verified/open — behavior can't be audited.");
  }
  if (gp?.is_mintable === "1") {
    risk += 15;
    reasons.push("Owner can mint new tokens (supply can be inflated).");
  }
  if (gp?.can_take_back_ownership === "1") {
    risk += 20;
    reasons.push("Ownership can be reclaimed even after being renounced.");
  }
  if (gp?.transfer_pausable === "1") {
    risk += 15;
    reasons.push("Transfers can be paused by the owner.");
  }
  if (gp?.hidden_owner === "1") {
    risk += 15;
    reasons.push("Hidden owner detected.");
  }
  if (gp?.selfdestruct === "1") {
    risk += 20;
    reasons.push("Contract can self-destruct.");
  }
  if (gp?.is_blacklisted === "1") {
    risk += 10;
    reasons.push("Owner can blacklist addresses from trading.");
  }
  if (gp?.is_in_dex === "0") {
    risk += 10;
    reasons.push("Not currently listed on a DEX (illiquid / cannot exit easily).");
  }
  const holders = parseInt(gp?.holder_count ?? "0", 10);
  if (holders && holders < 50) {
    risk += 10;
    reasons.push(`Very few holders (${holders}) — concentrated / new.`);
  }

  risk = Math.min(risk, 100);
  const verdict = risk >= 60 ? "DANGER" : risk >= 30 ? "CAUTION" : "SAFE";
  if (reasons.length === 0) reasons.push("No major risk signals detected.");

  return {
    address: addr,
    chain: "base",
    verdict,
    riskScore: risk,
    reasons,
    details: {
      tokenName: gp?.token_name ?? null,
      tokenSymbol: gp?.token_symbol ?? null,
      isHoneypot,
      buyTaxPct: buyTax,
      sellTaxPct: sellTax,
      isOpenSource: gp ? gp.is_open_source === "1" : null,
      isMintable: gp ? gp.is_mintable === "1" : null,
      holderCount: holders || null,
    },
    sources: [gp ? "goplus" : null, hp ? "honeypot.is" : null].filter(Boolean),
  };
}

// ---- Address safety: is this wallet/contract malicious? --------------------
export async function checkAddress(address) {
  const addr = address.toLowerCase();
  const data = (await fetchJson(`${GOPLUS_BASE}/address_security/${addr}?chain_id=${BASE_CHAIN_ID}`))?.result ?? null;

  if (!data) {
    return {
      address: addr,
      chain: "base",
      verdict: "UNKNOWN",
      flags: [],
      reasons: ["No data available. Treat with caution."],
      sources: [],
    };
  }

  const flagKeys = [
    "blacklist_doubt",
    "phishing_activities",
    "stealing_attack",
    "fake_kyc",
    "malicious_mining_activities",
    "darkweb_transactions",
    "cybercrime",
    "money_laundering",
    "financial_crime",
    "blackmail_activities",
    "sanctioned",
    "honeypot_related_address",
  ];
  const flags = flagKeys.filter((k) => data[k] === "1");
  const verdict = flags.length ? "DANGER" : "SAFE";
  const reasons = flags.length
    ? flags.map((f) => `Flagged for: ${f.replace(/_/g, " ")}.`)
    : ["No malicious-address flags found."];

  return { address: addr, chain: "base", verdict, flags, reasons, sources: ["goplus"] };
}
