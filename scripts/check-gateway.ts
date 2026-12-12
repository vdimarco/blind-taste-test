// Run after the first production deploy, from a linked project:
//   netlify dev:exec npx tsx scripts/check-gateway.ts
// It sends one short prompt to each model in the lineup and prints the result,
// so you know every model answers before you demo.
import { LINEUP } from "../lib/models.js";
import { complete } from "../lib/providers.js";

for (const spec of LINEUP) {
  const t0 = Date.now();
  try {
    const out = await complete(spec, "Reply with one short sentence about tea.", AbortSignal.timeout(30000));
    console.log(`OK   ${spec.id} ${Date.now() - t0} ms, ${out.inputTokens}+${out.outputTokens} tokens: ${out.text.slice(0, 80)}`);
  } catch (e) {
    console.log(`FAIL ${spec.id}: ${(e as Error).message}`);
  }
}
