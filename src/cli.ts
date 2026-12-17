// Usage: pnpm ask "Qual a população de Palmas no Censo 2022?"
import { createAgent } from './agent.js';
import { modelFromEnv, pricesFor } from './llm.js';

const question = process.argv.slice(2).join(' ').trim();
if (!question) {
  console.error('Uso: pnpm ask "<pergunta>"');
  process.exit(1);
}
const { model, modelId } = modelFromEnv();
const ask = createAgent({ model, prices: pricesFor(modelId), maxCostUsd: Number(process.env.MAX_COST_USD) || 0.01, maxSteps: Number(process.env.MAX_STEPS) || 6 });
const r = await ask(question);
console.log(r.answer);
console.error(`\n[${modelId}] ${r.steps} passos, ferramentas: ${r.toolCalls.join(', ') || 'nenhuma'}, tokens in/out: ${r.usage.inputTokens}/${r.usage.outputTokens}, custo estimado: ${r.costUsd === null ? 'n/d' : `US$ ${r.costUsd.toFixed(5)}`}`);
