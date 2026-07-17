import express from "express";
import { paymentMiddleware } from "x402-express";
import { facilitator as cdpFacilitator } from "@coinbase/x402";
import { checkToken, checkAddress, isAddress } from "./lib/safety.js";

const app = express();

const PORT = process.env.PORT || 3000;
const PAY_TO = process.env.PAY_TO_ADDRESS; // your receiving wallet (PUBLIC address only)
const NETWORK = process.env.NETWORK || "base-sepolia"; // "base" for mainnet earnings

if (!PAY_TO || !isAddress(PAY_TO)) {
  console.error("Set PAY_TO_ADDRESS in your environment to a valid 0x... wallet address.");
  process.exit(1);
}

// Choose a facilitator (the service that verifies + settles payments):
//  - FACILITATOR_URL set  -> use that facilitator (e.g. PayAI, or your self-hosted one).
//  - NETWORK=base, no URL -> Coinbase CDP facilitator (needs CDP_API_KEY_* ; auto-lists in Bazaar).
//  - otherwise            -> free public testnet facilitator, no keys needed.
const FACILITATOR_URL = process.env.FACILITATOR_URL;
let facilitatorConfig;
if (FACILITATOR_URL) {
  facilitatorConfig = { url: FACILITATOR_URL };
} else if (NETWORK === "base") {
  facilitatorConfig = cdpFacilitator;
} else {
  facilitatorConfig = { url: "https://x402.org/facilitator" };
}

// --- FREE routes (no payment) -------------------------------------------------
// Keep a free, descriptive root so humans AND agent crawlers understand the service.
app.get("/", (_req, res) => {
  res.json({
    service: "x402 On-Chain Safety API",
    description:
      "Pay-per-call safety checks for AI agents transacting on Base. " +
      "Returns a single normalized verdict (SAFE / CAUTION / DANGER) + reasons.",
    network: NETWORK,
    endpoints: {
      "GET /check/token?address=0x...":
        "Token safety: honeypot, buy/sell tax, mint/ownership risks -> risk score 0-100.",
      "GET /check/address?address=0x...":
        "Address safety: phishing, scam, sanctioned, money-laundering flags.",
    },
    pricing: { "/check/token": "$0.01", "/check/address": "$0.005" },
  });
});

// --- PAID routes (x402 payment gate) -----------------------------------------
app.use(
  paymentMiddleware(
    PAY_TO,
    {
      "GET /check/token": {
        price: "$0.01",
        network: NETWORK,
        config: {
          description:
            "On-chain token safety check on Base. Detects honeypots, high taxes, " +
            "mintable supply, reclaimable ownership, and more. Returns verdict + 0-100 risk score.",
          // Discovery metadata: lets the x402 Bazaar index + rank this endpoint.
          discoverable: true,
          inputSchema: {
            type: "object",
            properties: {
              address: { type: "string", description: "ERC-20 token contract address (0x...)" },
            },
            required: ["address"],
          },
          outputSchema: {
            type: "object",
            properties: {
              verdict: { type: "string", enum: ["SAFE", "CAUTION", "DANGER", "UNKNOWN"] },
              riskScore: { type: "number" },
              reasons: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
      "GET /check/address": {
        price: "$0.005",
        network: NETWORK,
        config: {
          description:
            "On-chain address reputation check on Base. Flags phishing, scams, " +
            "sanctioned, money-laundering and other malicious-address signals.",
          discoverable: true,
          inputSchema: {
            type: "object",
            properties: {
              address: { type: "string", description: "Wallet or contract address (0x...)" },
            },
            required: ["address"],
          },
          outputSchema: {
            type: "object",
            properties: {
              verdict: { type: "string", enum: ["SAFE", "DANGER", "UNKNOWN"] },
              flags: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
    facilitatorConfig
  )
);

// --- Handlers (only reached AFTER payment is verified) -----------------------
app.get("/check/token", async (req, res) => {
  const { address } = req.query;
  if (!isAddress(address)) {
    return res.status(400).json({ error: "Provide a valid ?address=0x... token contract." });
  }
  try {
    res.json(await checkToken(address));
  } catch (e) {
    res.status(502).json({ error: "Safety sources unavailable, try again." });
  }
});

app.get("/check/address", async (req, res) => {
  const { address } = req.query;
  if (!isAddress(address)) {
    return res.status(400).json({ error: "Provide a valid ?address=0x... address." });
  }
  try {
    res.json(await checkAddress(address));
  } catch (e) {
    res.status(502).json({ error: "Safety sources unavailable, try again." });
  }
});

app.listen(PORT, () => {
  console.log(`x402 Safety API listening on :${PORT} (network=${NETWORK}, payTo=${PAY_TO})`);
});
