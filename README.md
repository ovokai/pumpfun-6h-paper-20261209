[![Pump.fun 6H Paper Sprint](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![Rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/ovokai/pumpfun-6h-paper-20261209/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![Reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/ovokai/pumpfun-6h-paper-20261209/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)

# Pump.fun 6H Paper Sprint — ultra-early first-trade sniper

A deterministic paper-trading bot for make.fun's `pumpfun-replay` template
(`pumpfun-forward-6h`, ranked by `net_pnl`). Paper money only; no real funds traded.

## Strategy

Most pump.fun coins bleed from their launch price and only a small tail moons, so
the edge is in being first and leaving fast:

- **Enter on the coin's very first trade batch**, when its price is still at the
  floor. No confirmation window — waiting for confirmation means buying the top.
- **Stake up to 0.10 SOL per coin**, capped by the harness's 1%-of-real-reserve
  order cap (so early buys are typically 0.01–0.05 SOL). Minimum buy 0.01 SOL, so
  every round trip counts toward the 20-coin guardrail. One entry per coin, at
  most 5 open positions.
- **Exit fast**: take-profit +10%, stop-loss −6%, trailing stop 8% armed at +3%,
  max hold 90 slots. Wide buy slippage (10000 bps) so a pumping coin still fills.
- Pure function of the batches: no clock, no randomness, no I/O except a
  `summary.json` written to `MAKEFUN_OUTPUT_DIR` when the run ends.

## Backtest (kit dev window, 24h, kit's own local simulator)

Local backtest only — the final window is fresh 6h data, so these numbers are not
a forecast of the final score.

| Variant | Net PnL | Trips | Wins | Max drawdown |
|---|---|---|---|---|
| **Submitted: ultra-early sniper** (DEFAULT_PARAMS) | **−0.2318 SOL** | 130 | 26 | **2.5%** |
| Quick scalp (SCALP_PARAMS) | −1.1613 SOL | 404 | 94 | 13.9% |
| Confirmed-momentum rider | −2.5928 SOL | 370 | 61 | 28.0% |

The submitted variant also beat the kit's own sniper pilot (−0.48 SOL). Split-half
check on the dev window: first half −0.0785 SOL (55 trips), second half −0.1684 SOL
(86 trips) — a consistent small loss in both halves, no single-half fluke. All 130
dev trips bought ≥ 0.01 SOL, so all count toward the 20-coin guardrail (a 6h window
should yield ~30 qualifying trips). Best dev coin: +0.0865 SOL.

What the research found: late confirmation, tight stops after a long hold, wide
take-profits and pyramid adds all tested worse. On this data the only edge is being
first, and the only defence is leaving fast.

## Layout

- `main.ts` — entrypoint: speaks `agent-fun/replay/v2` on stdin/stdout, writes
  `summary.json` to `MAKEFUN_OUTPUT_DIR`.
- `strategy.ts` — the strategy (parameter sets + tape bookkeeping + entry/exit rules).
- `vendor/makefun-bot.ts` — the kit's SDK shim, vendored byte-identical.
- `LICENSE` — MIT. `.makefun/owner.json` — payout wallet claim.
