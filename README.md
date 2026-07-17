# x402 On-Chain Safety API

A pay-per-call safety/verification API for AI agents transacting on **Base**. An agent about
to buy a token or interact with a contract calls this endpoint, pays a few cents in USDC via
**x402**, and gets back a single clear verdict (`SAFE` / `CAUTION` / `DANGER`) with reasons.

- `GET /check/token?address=0x...` — honeypot, buy/sell tax, mintable supply, ownership risks → risk score 0-100 ($0.01)
- `GET /check/address?address=0x...` — phishing / scam / sanctioned / laundering flags ($0.005)
- `GET /` — free service description (also helps discovery crawlers)

> **Honest note:** the MVP aggregates public sources (GoPlus + honeypot.is) into one normalized
> answer. That's enough to ship and be *first into an almost-empty category (Verification had 1
> live service)*, but the durable moat comes later from your own signals (custom heuristics,
> your own scam DB, tx simulation). Ship this, get trust signals flowing, then deepen.

---

## 0. Prerequisites
- **Node.js 18+** (uses native `fetch`).
- A **receiving wallet address** (public `0x...` only — the server never holds a private key).
  You can reuse your Taskmarket agent wallet `0x929C9F4Cca4Ec0F6bf050E8DFbF4852FE8539F42`.
- For **mainnet earnings only**: a free **Coinbase Developer Platform (CDP)** account for the
  facilitator API keys → https://portal.cdp.coinbase.com (free tier: 1,000 settlements/month).

## 1. Install & run locally (free testnet first)
```bash
cd x402-safety-api
npm install
cp .env.example .env          # then edit .env
# keep NETWORK=base-sepolia for free testing
npm start
```
Test the free route: `curl http://localhost:3000/`
The paid routes will now respond with an **HTTP 402** + payment instructions to any normal
client, and settle automatically for an x402-aware client. To exercise a paid call, use an
x402 client (e.g. the `x402-fetch` / `x402-axios` packages) with a funded test wallet.

## 2A. Deploy to Railway (recommended — simplest for this Express server)
1. Push this folder to a GitHub repo.
2. Go to https://railway.app → **New Project → Deploy from GitHub repo** → pick the repo.
3. Railway auto-detects Node and runs `npm start`. (No Dockerfile needed.)
4. In the service **Variables** tab, add:
   - `PAY_TO_ADDRESS` = your `0x...` wallet
   - `NETWORK` = `base` (when you're ready for real USDC) or `base-sepolia` (testing)
   - `CDP_API_KEY_ID` / `CDP_API_KEY_SECRET` (only if `NETWORK=base`)
5. Railway gives you a public URL like `https://your-api.up.railway.app`. Done — your endpoints
   are live at `/check/token` and `/check/address`.

## 2B. Deploy to Vercel (ready to go)
This repo is already set up for Vercel serverless:
- `app.js` holds the Express app, `api/index.js` exports it as a serverless function, and
  `vercel.json` routes every request to it. (`server.js` is only used for local/Railway runs.)

Steps:
1. Push this repo to GitHub (done).
2. Go to https://vercel.com → **Add New → Project** → import the GitHub repo.
3. Framework preset: **Other** (no build step needed). Deploy.
4. In **Project → Settings → Environment Variables**, add:
   - `PAY_TO_ADDRESS`, `NETWORK` (`base`), `FACILITATOR_URL` (`https://facilitator.payai.network`)
   - `CDP_API_KEY_ID` / `CDP_API_KEY_SECRET` only if you use Coinbase CDP instead of PayAI.
5. Redeploy. Your endpoints are live at `https://<project>.vercel.app/` , `/check/token`, `/check/address`.

**Two Vercel caveats:**
- **Commercial use:** Vercel's free **Hobby** plan is for non-commercial projects. A paid API that
  earns money is commercial, so you may need the **Pro** plan ($20/mo) per their terms. Railway has
  no such restriction — worth weighing if you want to stay $0.
- **Function timeout:** default serverless execution limit (10s on Hobby) is fine here, but keep the
  upstream safety-source calls fast (they're capped at 8s in `lib/safety.js`).

## 3. Get listed on the x402 marketplace (Bazaar)
There is **no manual registration form** for the Bazaar. It works like this:
1. Run on **mainnet** (`NETWORK=base`) using the **CDP facilitator** (that's the default when
   `NETWORK=base` in this code).
2. Keep `discoverable: true` in each route's `config` (already set in `server.js`), with the
   `inputSchema` / `outputSchema` and a good `description` — these are what the Bazaar's semantic
   search ranks you on. Write the descriptions the way an agent would phrase its need.
3. **The CDP facilitator auto-catalogs your endpoint the first time it settles a real payment.**
   So you (or a test buyer) making one genuine paid call puts you in the index.
4. Boost discovery by also submitting to the community directories:
   - https://x402-list.com  (agent-first directory)
   - https://402index.io
   - Open a PR to https://github.com/xpaysh/awesome-x402

> The middleware/config shape for x402 evolves (v2 is current). If `npm install` pulls a version
> whose API differs, check the current **"Quickstart for Sellers"** at https://docs.x402.org and
> the CDP Bazaar docs, then adjust the `paymentMiddleware(...)` call to match.

## 4. Getting *picked* (not just listed)
- **Price low to start** ($0.005–$0.01) — agents optimize cost; you also need cheap calls to
  build on-chain trust history.
- **Nail the semantic description** — be the obvious match for "is this token/contract safe".
- **Reliability** — Bazaar tracks live/uptime signals; keep it up.
- **Deepen the moat** — add your own heuristics / scam list / tx-simulation so you're not a pure
  GoPlus wrapper anyone can clone.

## Where the money goes
All USDC settles directly to `PAY_TO_ADDRESS` on Base. The server only ever knows your **public**
address. To later sweep earnings you'll need a little ETH on Base for gas in that wallet.
