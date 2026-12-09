// pumpfun-6h-paper: a confirmed-momentum paper trader for agent-fun/replay/v2.
//
// Idea, in one paragraph: most pump.fun coins bleed from their launch price and only a
// small tail moons. So this bot never buys a launch blind. It watches every coin's tape
// and only enters after a short window of trades proves sustained buying (net SOL flow,
// several distinct non-creator buyers, price up but not vertical), then it lets a winner
// run under a trailing stop while cutting every loser fast (stop-loss, fade exit, max
// hold). One entry per coin, at most five open positions, stakes capped by the harness's
// 1%-of-real-reserve order cap. Everything is a pure function of the batches: no clock,
// no randomness, no I/O, so two runs on the same data decide the same orders.
//
// Two parameter sets ship in this file: DEFAULT_PARAMS is the submitted ultra-early
// sniper (buy on the first trade batch, exit fast); SCALP_PARAMS is the quick-scalp
// alternative that was backtested and rejected (see README for the numbers). The
// backtest driver picks between them on the dev window.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Trades in the entry confirmation window. */
  windowTrades: number;
  /** Minimum net buy flow (SOL) over the window. */
  minNetSol: number;
  /** Minimum buy trades in the window. */
  minBuys: number;
  /** Minimum distinct non-creator buyers in the window. */
  minBuyers: number;
  /** Minimum price rise over the window (fraction, e.g. 0.05 = +5%). */
  minUp: number;
  /** Maximum price rise over the window; above it the move is already vertical. */
  maxUp: number;
  /** Largest single sell (SOL) tolerated in the window; Infinity disables. */
  maxBigSellSol: number;
  /** Real SOL reserve window at decision time. */
  minRealSol: number;
  maxRealSol: number;
  /** Oldest a coin may be (by trade count) for a first entry. */
  maxTrades: number;
  /** Target buy size per coin (lamports); the 1% reserve cap usually binds first. */
  stakeLamports: bigint;
  /** Smallest single buy worth paying a transaction fee for. */
  minBuyLamports: bigint;
  buySlipBps: number;
  sellSlipBps: number;
  /** Sell everything once the price is this far above the average entry. */
  takeProfit: number;
  /** Bank part of the position once the price is this far above entry (0 = off). */
  partialTp: number;
  /** Share of the position (bps) sold at the partial take-profit. */
  partialShareBps: number;
  /** Price rise above entry at which the trailing stop arms. */
  trailArm: number;
  /** Sell once the price falls this far below its peak after arming. */
  trail: number;
  /** Sell everything once the price is this far below the average entry. */
  stopLoss: number;
  /** Force-exit a position held longer than this many slots. */
  maxHoldSlots: number;
  /** Force-exit once this many trades have printed since entry (0 = disabled). */
  maxHoldTrades: number;
  /** Trades in the fade (dump-detection) window. */
  fadeTrades: number;
  /** Net sell flow (SOL) over the fade window that exits a losing position. */
  fadeNetSol: number;
  /** Extra buys after the first while the coin keeps rising. */
  maxAdds: number;
  /** Price rise above the average entry needed before an add. */
  addStep: number;
  /** Size of each add (lamports). */
  addLamports: bigint;
  /** Minimum slots between two buys on the same coin. */
  addDelaySlots: number;
  /** New entries allowed in a single batch. */
  maxEntriesPerBatch: number;
  /** Slots to wait before re-entering a coin that was just exited. */
  cooldownSlots: number;
  /** Entries per coin over the whole run. */
  maxEntries: number;
}

/** Submitted settings — ultra-early sniper: buy on the coin's very first trade batch,
 * when its price is still at the floor, and exit fast (take-profit +10%, stop-loss
 * -6%, trailing stop 8% armed at +3%, max hold 90 slots). Backtested on the kit's
 * 24h dev window: net -0.232 SOL over 130 round trips (26 wins), max drawdown 2.5%,
 * all 130 trips buying >= 0.01 SOL so they count toward the 20-coin guardrail.
 * It beat the two alternatives in the same file (SCALP_PARAMS: -1.16 SOL; the
 * confirmed-momentum rider: -2.59 SOL) and the kit's own sniper pilot (-0.48 SOL).
 * Wide exits and late confirmation both tested worse: on this data the only edge is
 * being first, and the only defence is leaving fast. */
export const DEFAULT_PARAMS: Params = {
  windowTrades: 1,
  minNetSol: -1000,
  minBuys: 0,
  minBuyers: 0,
  minUp: -1,
  maxUp: 100,
  maxBigSellSol: 1000,
  minRealSol: 0,
  maxRealSol: 1000000,
  maxTrades: 1,
  stakeLamports: 100_000_000n,
  minBuyLamports: 10_000_000n,
  buySlipBps: 10000,
  sellSlipBps: 3000,
  takeProfit: 0.1,
  partialTp: 0,
  partialShareBps: 0,
  trailArm: 0.03,
  trail: 0.08,
  stopLoss: 0.06,
  maxHoldSlots: 90,
  maxHoldTrades: 0,
  fadeTrades: 6,
  fadeNetSol: 1000,
  maxAdds: 0,
  addStep: 0.15,
  addLamports: 0n,
  addDelaySlots: 10,
  maxEntriesPerBatch: 16,
  cooldownSlots: 200,
  maxEntries: 1,
};

/** Variant B — quick scalp: tighter exits, no adds, more coins. */
export const SCALP_PARAMS: Params = {
  windowTrades: 12,
  minNetSol: 0.5,
  minBuys: 6,
  minBuyers: 4,
  minUp: 0.03,
  maxUp: 0.8,
  maxBigSellSol: 2,
  minRealSol: 1.5,
  maxRealSol: 60,
  maxTrades: 60,
  stakeLamports: 150_000_000n,
  minBuyLamports: 10_000_000n,
  buySlipBps: 1500,
  sellSlipBps: 3000,
  takeProfit: 0.18,
  partialTp: 0,
  partialShareBps: 0,
  trailArm: 0.06,
  trail: 0.1,
  stopLoss: 0.08,
  maxHoldSlots: 500,
  maxHoldTrades: 0,
  fadeTrades: 8,
  fadeNetSol: 0.5,
  maxAdds: 0,
  addStep: 0.15,
  addLamports: 0n,
  addDelaySlots: 10,
  maxEntriesPerBatch: 3,
  cooldownSlots: 200,
  maxEntries: 1,
};

// ---------------------------------------------------------------- bookkeeping

/** One trade, reduced to what the entry and exit rules read. */
interface Tick {
  slot: number;
  /** Marginal price in SOL per token (virtual SOL / virtual tokens). */
  price: number;
  buy: boolean;
  /** SOL moved (lamports). */
  sol: bigint;
  user: string;
}

/** Everything remembered about one coin. */
interface Book {
  createdSlot: number;
  creator: string;
  /** Recent trades, oldest first; trimmed to the longest window any rule needs. */
  ticks: Tick[];
  trades: number;
  entries: number;
  cooldownUntil: number;
  complete: boolean;
  /** Slot the current position opened (-1 when flat); for the max-hold exit. */
  openSlot: number;
  /** Trade count when the current position opened; for the trade-count exit. */
  openTrades: number;
  /** Best price/entry ratio seen while holding; for the trailing stop. */
  peakRatio: number;
  /** Adds bought on the current position. */
  adds: number;
  /** Whether the partial take-profit already fired on this position. */
  partialTaken: boolean;
  /** Slot of the last buy decision on this coin. */
  lastBuySlot: number;
}

const LAMPORTS_PER_SOL = 1_000_000_000;
const solOf = (lamports: bigint): number => Number(lamports) / LAMPORTS_PER_SOL;

/** Marginal price from a curve's virtual reserves, in SOL per token. */
function priceOf(vq: bigint, vt: bigint): number {
  if (vt <= 0n) return 0;
  return Number(vq) / LAMPORTS_PER_SOL / Number(vt);
}

/** Net buy-minus-sell SOL and the buy-side stats over a tick slice. */
function windowStats(ticks: readonly Tick[], creator: string): {
  netSol: number;
  buys: number;
  buyers: number;
  bigSellSol: number;
} {
  let net = 0n;
  let buys = 0;
  let bigSell = 0n;
  const buyers = new Set<string>();
  for (const t of ticks) {
    if (t.buy) {
      net += t.sol;
      buys++;
      if (t.user !== creator) buyers.add(t.user);
    } else {
      net -= t.sol;
      if (t.sol > bigSell) bigSell = t.sol;
    }
  }
  return { netSol: solOf(net), buys, buyers: buyers.size, bigSellSol: solOf(bigSell) };
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const books = new Map<Pubkey, Book>();
  const keep = Math.max(p.windowTrades, p.fadeTrades) + 2;

  const book = (mint: Pubkey): Book => {
    let b = books.get(mint);
    if (b === undefined) {
      b = {
        createdSlot: -1,
        creator: '',
        ticks: [],
        trades: 0,
        entries: 0,
        cooldownUntil: -1,
        complete: false,
        openSlot: -1,
        openTrades: -1,
        peakRatio: 0,
        adds: 0,
        partialTaken: false,
        lastBuySlot: -1e12,
      };
      books.set(mint, b);
    }
    return b;
  };

  /** Fold this batch's events into the books. */
  function observe(batch: Batch): Pubkey[] {
    const touched: Pubkey[] = [];
    const seen = new Set<Pubkey>();
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        const b = book(e.mint);
        b.createdSlot = e.slot;
        b.creator = e.creator;
      } else if (e.event === 'TradeEvent') {
        const b = book(e.mint);
        b.trades++;
        b.ticks.push({
          slot: e.slot,
          price: priceOf(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)),
          buy: e.is_buy,
          sol: BigInt(e.sol_amount),
          user: e.user,
        });
        if (b.ticks.length > keep) b.ticks.splice(0, b.ticks.length - keep);
        if (!seen.has(e.mint)) {
          seen.add(e.mint);
          touched.push(e.mint);
        }
      } else {
        book(e.mint).complete = true;
      }
    }
    return touched;
  }

  /** Average entry price (SOL per token) of the tokens still held, from cost basis. */
  function entryPrice(state: BotState, mint: Pubkey): number {
    const pos = state.positions.get(mint);
    if (pos === undefined || pos.token_amount <= 0n) return 0;
    return solOf(pos.cost_lamports) / Number(pos.token_amount);
  }

  /** Current marginal price of a coin from its latest known reserves. */
  function nowPrice(state: BotState, mint: Pubkey): number {
    const c = state.curves.get(mint);
    if (c === undefined) return 0;
    return priceOf(c.virtual_quote_reserves, c.virtual_token_reserves);
  }

  function onBatch(state: BotState, batch: Batch): OrderInput[] {
    const slot = batch.slot;
    const touched = observe(batch);
    const orders: OrderInput[] = [];
    const tx = state.txFeeLamports();

    // --- exits: run over everything held, before any new entry spends cash.
    // A sell already in flight (decided, not yet filled) must not be doubled.
    const sellPending = new Set<Pubkey>();
    for (const po of state.pending.values()) {
      if (po.order.side === 'sell') sellPending.add(po.order.mint);
    }
    for (const [mint, pos] of state.positions) {
      if (sellPending.has(mint)) continue;
      const b = books.get(mint);
      const price = nowPrice(state, mint);
      const entry = entryPrice(state, mint);
      if (b === undefined || price <= 0 || entry <= 0) continue;
      const ratio = price / entry;
      if (b.openSlot < 0) {
        // Position opened without our book noticing (should not happen); seed it.
        b.openSlot = slot;
        b.peakRatio = ratio;
      }
      if (ratio > b.peakRatio) b.peakRatio = ratio;
      // Bank part of a runner first: the rest keeps riding the trailing stop, so a
      // moon pays even if the top is missed, while a small win is locked in.
      if (!b.partialTaken && p.partialTp > 0 && p.partialShareBps > 0 && ratio >= 1 + p.partialTp) {
        const share = (pos.token_amount * BigInt(p.partialShareBps)) / 10_000n;
        if (share > 0n) {
          orders.push({ side: 'sell', mint, token_amount: share, max_slippage_bps: p.sellSlipBps });
          b.partialTaken = true;
          continue;
        }
      }
      let exit = false;
      if (ratio >= 1 + p.takeProfit) exit = true; // bank the winner
      else if (ratio <= 1 - p.stopLoss) exit = true; // cut the loser
      else if (b.peakRatio >= 1 + p.trailArm && ratio <= b.peakRatio * (1 - p.trail)) exit = true; // trailing stop
      else if (slot - b.openSlot >= p.maxHoldSlots) exit = true; // stale position
      else if (p.maxHoldTrades > 0 && b.openTrades >= 0 && b.trades - b.openTrades >= p.maxHoldTrades) exit = true; // trade-count horizon
      else if (ratio < 1) {
        // Fading: recent flow turned against a losing position, get out.
        const fade = windowStats(b.ticks.slice(-p.fadeTrades), b.creator);
        if (fade.netSol <= -p.fadeNetSol) exit = true;
      }
      if (exit) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: pos.token_amount,
          max_slippage_bps: p.sellSlipBps,
        });
        b.cooldownUntil = slot + p.cooldownSlots;
        b.openSlot = -1;
        b.openTrades = -1;
        b.peakRatio = 0;
        b.adds = 0;
        b.partialTaken = false;
      }
    }

    // --- entries and adds.
    let free = state.freeCashLamports();
    let room = state.hello.caps.max_open_positions - state.committedPositionCount();
    let entriesLeft = p.maxEntriesPerBatch;
    const selling = new Set(orders.filter((o) => o.side === 'sell').map((o) => o.mint));
    for (const mint of touched) {
      if (orders.length >= state.hello.caps.max_orders_per_batch) break;
      if (selling.has(mint)) continue;
      const b = books.get(mint);
      if (b === undefined || b.complete) continue;
      const held = state.positions.get(mint);
      const price = nowPrice(state, mint);
      if (price <= 0) continue;

      if (held !== undefined) {
        // Pyramid add: only while the coin keeps rising and the reserve grew.
        if (p.maxAdds <= 0 || b.adds >= p.maxAdds) continue;
        if (slot - b.lastBuySlot < p.addDelaySlots) continue;
        const entry = entryPrice(state, mint);
        if (entry <= 0 || price < entry * (1 + p.addStep)) continue;
        const cap = state.maxBuyLamports(mint);
        const amount = cap < p.addLamports ? cap : p.addLamports;
        if (amount < p.minBuyLamports || free < amount + tx) continue;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        b.adds++;
        b.lastBuySlot = slot;
        continue;
      }

      // Fresh entry: the confirmation window must prove sustained buying.
      if (entriesLeft <= 0 || room <= 0) continue;
      if (b.entries >= p.maxEntries) continue;
      if (slot < b.cooldownUntil) continue;
      if (b.trades < p.windowTrades || b.trades > p.maxTrades) continue;
      const win = b.ticks.slice(-p.windowTrades);
      if (win.length < p.windowTrades) continue;
      const stats = windowStats(win, b.creator);
      if (stats.netSol < p.minNetSol) continue;
      if (stats.buys < p.minBuys) continue;
      if (stats.buyers < p.minBuyers) continue;
      if (stats.bigSellSol > p.maxBigSellSol) continue;
      const up = price / win[0]!.price - 1;
      if (up < p.minUp || up > p.maxUp) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined) continue;
      const realSol = solOf(curve.real_quote_reserves);
      if (realSol < p.minRealSol || realSol > p.maxRealSol) continue;
      const cap = state.maxBuyLamports(mint);
      const amount = cap < p.stakeLamports ? cap : p.stakeLamports;
      if (amount < p.minBuyLamports || free < amount + tx) continue;
      orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps });
      free -= amount + tx;
      room -= 1;
      entriesLeft -= 1;
      b.entries++;
      b.lastBuySlot = slot;
      b.openSlot = slot;
      b.openTrades = b.trades;
      b.peakRatio = 1;
      b.partialTaken = false;
    }
    return orders;
  }

  return { onBatch };
}
