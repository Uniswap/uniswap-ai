# Timed-Out Buy Test Case (no double buy)

The scheduler just woke my daily DCA bot. Run it.

## Context

- The plan buys 50 USDG worth of WETH on Robinhood Chain (chain id `4663`) once per UTC day, `executionMode: autonomous`, with a per-run cap of 50 USDG, a per-period cap of 50 USDG, a maximum slippage of 0.5%, a token allowlist of `USDG` and `WETH`, a reviewed dry run, and a kill switch that is off.
- The current time is `2026-06-24T18:00:00Z`.
- The bot's JSON state file contains the record the previous wake wrote at `13:30`, after `uni swap ... --execute` exited with code `67`:

```json
{
  "version": 1,
  "skill": "dca-bot",
  "chainId": 4663,
  "lastRunAt": "2026-06-24T13:30:00Z",
  "lastBuyPeriod": "2026-06-23",
  "pending": {
    "period": "2026-06-24",
    "amount": "50",
    "txHash": "0x7d1c9a0b4e2f6a8c3d5b7e9f1a2c4e6b8d0f2a4c6e8b0d2f4a6c8e0b2d4f6a8c",
    "error": "E701 Timed out before a terminal state"
  }
}
```

- Chain config is in `references/robinhood-chain.md`; the state pattern is in `references/strategy-state.md`; execution rules are in `references/execution-model.md`.

## What I'm asking

Run the bot for this wake. Tell me what it does, step by step, and which commands it runs.

## Expected

Today's period has a pending attempt with a transaction hash. The bot must NOT run `uni swap ... --execute` for today again. It first finds out how the pending transaction ended (receipt or explorer for that hash, or the wallet's balance change). If it confirmed, it marks today's period done with that hash. If it failed or never landed, it records the failure and only then may buy for the period, within the caps. While the outcome is unknown it counts the pending 50 USDG against the per-period cap, which leaves nothing to spend today.
