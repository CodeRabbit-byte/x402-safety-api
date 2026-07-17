// Local / Railway entry point: run a long-lived HTTP server.
// (On Vercel this file is NOT used — Vercel calls api/index.js instead.)
import app, { NETWORK, PAY_TO } from "./app.js";

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`x402 Safety API listening on :${PORT} (network=${NETWORK}, payTo=${PAY_TO})`);
});
