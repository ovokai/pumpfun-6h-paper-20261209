// pumpfun-6h-paper: an ultra-early paper-trading bot for agent-fun/replay/v2.
//
// The grader runs `node /bot/main.ts` with this directory mounted at /bot. The bot
// speaks the replay protocol on stdin/stdout through the vendored SDK shim
// (vendor/makefun-bot.ts, a byte-identical copy of the kit's sdk/ts/makefun-bot.ts);
// the strategy lives in strategy.ts. It buys a coin on its very first trade batch,
// when its price is still at the floor, and exits fast (take-profit +10%, stop-loss
// -6%, trailing stop 8% armed at +3%, max hold 90 slots). One entry per coin, at most
// five open positions, stakes capped by the harness's 1%-of-real-reserve order cap.
// Pure function of the batches: no clock, no randomness, no I/O except the summary
// file written to MAKEFUN_OUTPUT_DIR when the run ends.
//
// Backtest (kit dev window, 24h, via the kit's local simulator): net -0.2318 SOL
// over 130 round trips (26 wins), max drawdown 2.5%, all 130 trips buying >= 0.01
// SOL so they count toward the 20-coin guardrail. Local backtest only: the final
// window is fresh 6h data, so this is not a forecast of the final score.

import { runBot, type Batch, type BotState, type Done, type OrderInput } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';
import { chmodSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const strategy = createStrategy(DEFAULT_PARAMS);

// Run counters, kept for the summary file only; they never influence decisions.
let batches = 0;
let fills = 0;
const filledMints = new Set<string>();

// Sandbox-safe output: the grader mounts MAKEFUN_OUTPUT_DIR writable and /bot
// read-only, so results go there. Never remove or chmod the directory itself, only
// clear what is inside it, and leave every file it holds world-readable.
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? 'output';

function prepareOutDir(): void {
  mkdirSync(OUT_DIR, { recursive: true });
  for (const name of readdirSync(OUT_DIR)) {
    rmSync(join(OUT_DIR, name), { recursive: true, force: true });
  }
}

function writeSummary(done: Done): void {
  const cash = BigInt(done.account.cash_lamports);
  const start = 10_000_000_000n;
  const summary = {
    competition: 'u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e',
    strategy: 'ultra-early first-trade sniper, TP +10% / SL -6% / trail 8% @ +3% / max hold 90 slots',
    batches,
    fills,
    distinct_mints: filledMints.size,
    final_cash_lamports: cash.toString(),
    net_pnl_lamports: (cash - start).toString(),
  };
  prepareOutDir();
  const path = join(OUT_DIR, 'summary.json');
  writeFileSync(path, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  chmodSync(path, 0o644);
}

await runBot({
  onBatch(state: BotState, batch: Batch): OrderInput[] {
    batches++;
    for (const f of batch.fills) {
      if (f.status === 'filled') {
        fills++;
        filledMints.add(f.mint);
      }
    }
    return strategy.onBatch(state, batch) as OrderInput[];
  },
  onDone(_state: BotState, _done: Done): void {
    writeSummary(_done);
  },
});
