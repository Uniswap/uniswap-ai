# Execution model

How uniswap-trading-tools skills execute trades. The rule: skills never build swap, quote, approval, or signing logic themselves. They delegate.

## Prefer the uni CLI

Execute every swap with the `uni` CLI, Uniswap's swap CLI, as documented in the `swap-integration` skill (uniswap-trading). `uni` calls the Trading API and handles token approval, Permit2, UniswapX orders, gas, and submission itself, and refuses to sign a transaction that does not match its quote. A skill only supplies the tokens, the amount, and the chain.

| Step                                              | Command                                                                                                                 |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Price a leg or check a price condition            | `uni quote <tokenIn> <tokenOut> <amount> --chain <chainId> --format json`                                               |
| Dry-run / preview a swap                          | `uni swap <tokenIn> <tokenOut> <amount> --chain <chainId> --slippage <maxSlippagePct> --gas-speed normal --format json` |
| Broadcast (see [Execution mode](#execution-mode)) | the same `uni swap` command with `--execute`                                                                            |

- Tokens are `0x` addresses from the selected target-chain template (or `ETH` for the native token where the chain's gas token is ETH). Amounts are human-readable decimals, not base units, rounded down to the token's decimals (an amount with more decimals than the token has is refused with `E103`). `--chain` takes the template's chain id.
- Always pass `--slippage` with the operator's maximum slippage guardrail. Without it `uni` uses the Trading API's tolerance, which can be up to 5.5%. Pass `--gas-speed normal` for scheduled trades: `uni` defaults to `urgent`.
- `uni swap` without `--execute` signs nothing; it is the dry run. Its `wallet` and `chainId` fields name the address and chain `--execute` would use: check them against the template's wallet and numeric chain id before any broadcast. `--execute` fetches a fresh quote, so the trade that runs can differ from the preview within the `--slippage` bound: say so when showing a preview in `confirm` mode.
- Read the result from the JSON: `txHash`, `status`, and `explorerUrl` (or `orderId` for a UniswapX order). Branch on the exit code:

| Exit | Meaning                                    | What the skill does                                                                                                                       |
| ---- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Success                                    | Record the result.                                                                                                                        |
| `64` | Bad input                                  | Record the error. Do not retry.                                                                                                           |
| `2`  | Missing key or wallet                      | Stop and report.                                                                                                                          |
| `65` | Network or API failure                     | Retry on a later wake. An `E502` whose message says `No quotes available` means the pair has no route: record a skip instead of retrying. |
| `66` | On-chain revert                            | Record it (transfer-restriction reverts land here).                                                                                       |
| `67` | Timed out before a final state             | Record the attempt as **pending** (see below). Do not re-execute.                                                                         |
| `69` | Precondition, such as too little gas       | Skip and report.                                                                                                                          |
| `70` | An integrity check refused a quote or sign | Record it as **pending** if it carries a `txHash`, otherwise as failed. Never retry automatically: earlier steps may have moved funds.    |
| `1`  | Anything else                              | Stop and report.                                                                                                                          |

- **Pending attempts.** Any error that carries a `txHash`, and every exit `67`, may still land on chain. Write the attempt to state as pending, with its `txHash` (or the time and wallet when there is none), before doing anything else. While a pending attempt exists for a period, intent or leg, do not run `--execute` for it again: on the next wake, look the hash up (receipt or explorer) or check the wallet's balance change, and mark it done or failed from what you find. Count a pending attempt's amount against the spend caps until it resolves. This is what stops a slow transaction from turning into a double buy.
- `uni` reads `UNI_API_KEY` and the signer (`UNI_PRIVATE_KEY` or `UNI_MNEMONIC`) from the environment or `~/.uniswap/.env`. Never read, print, or store those values in state or logs.
- Install it from [Uniswap/uni-cli-releases](https://github.com/Uniswap/uni-cli-releases) (macOS and Linux).

**Fallback: the Trading API path.** When `uni` cannot run in the agent's environment, the wallet is not a local private key or mnemonic (for example a smart account), or `uni` does not support the target chain or token, use the raw Trading API flow in `swap-integration` instead: `check_approval` then `quote` then `swap`, then sign and broadcast via viem, passing the target chain id and that chain's router / token addresses from the selected template.

Why a router path and not raw on-chain calls: target-chain templates may have RPC, signing, or raw-transaction constraints. Skills always execute through `uni` or the Trading API / router path regardless of chain, so router-compatible constraints should not block them.

## ETH / WETH normalization

Most Uniswap pools hold WETH, so a pool `Swap` log always references WETH. A native-ETH leg of a swap is a router wrap/unwrap step, not an ERC-20 transfer event. Skills must therefore:

- Treat ETH and WETH as **equivalent** for allowlist checks and asset matching. A leader buying ETH and a copy of that buy denominated in WETH are the same asset.
- Choose the execution form from the follower's or agent wallet's balances, because `uni` swaps exactly the token it is given: `ETH` (native, which `uni` maps to the zero address) and the WETH address are different tokens to it, and it does not wrap or unwrap on its own. To spend, pass `ETH` when the wallet holds native ETH and the WETH address when it holds WETH; if it holds too little of the chosen form, skip and report (an `E801` balance error, exit `69`). To receive, pass the form the operator configured (default: `ETH`). Never hand-roll a separate wrap or unwrap transaction.

This is the rule the copy-trade skill cites when matching a leader's ETH activity against a WETH pool log.

## Funding

Skills do not own funding. The selected target-chain template describes how the operator funds the agent wallet and whether any bridge, on-ramp, or auto-funding path exists. On insufficient token balance or insufficient gas, skills **skip the action and report it**; they never attempt to auto-fund, top up, or move funds onto the chain unless that behavior is explicitly provided outside the skill.

## Equity market hours

RWAs may have off-hours liquidity limits, so skills should know whether equity markets are open. The selected target-chain template provides the authoritative source or fallback for regular-hours windows, timezone, exchange calendar, and holiday set.

## Execution mode

Every skill exposes an execution mode chosen by the operator who runs the agent:

| Mode                | Behavior                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `confirm` (default) | Run the `uni swap` preview, show it, and add `--execute` only after the user approves that transaction. Reuses the swap-integration spend gate. |
| `autonomous`        | Run `uni swap --execute` without per-transaction prompts, only within guardrails.                                                               |

Autonomous mode requires all of: a spend cap (per run and per period), a maximum slippage, a token allowlist, a dry-run first (a `uni swap` preview the operator has reviewed), and a kill switch. The skills pre-approve only read-only `uni` commands, so in Claude Code an unattended run also needs the operator to allow `Bash(uni swap:*)` in that agent's own permission settings; in `confirm` mode leave it unallowed, so the harness prompts before every `uni swap` as well. Default to `confirm`. Never add `--execute` in any other case: it is the only gate between a preview and spent funds. This mirrors the session-key / spend-permission model used by agent wallets.

## Operator guardrail collection

Before a skill runs with real funds, it must read configured guardrails and ask the operator for any missing spend caps. Use `AskUserQuestion` when available, or collect the same values through conversation.

Every skill needs:

- **Per-run spend cap**: the maximum notional the skill may spend in one invocation.
- **Per-period spend cap**: the maximum notional the skill may spend across the configured cadence period.
- **Maximum slippage**: the percentage passed as `--slippage` on every `uni swap` (default `0.5`).

Copy-trade also needs:

- **Per-mirror spend cap**: the maximum notional for any single mirrored leader intent.

Caps must include the funding token or denomination used for comparison. If a required cap is missing, do not enter `autonomous` mode. In `confirm` mode, still ask for the caps during setup; if the operator declines to set them, rely on the per-transaction confirmation gate and report that autonomous mode remains unavailable.

## Data and pricing

All execution-related data comes from Uniswap, never from venue-specific APIs:

- **Prices and quotes**: use `uni quote` (or the Trading API `/quote` fallback, via `swap-integration`) or, for on-chain reads, `V4Quoter` and `StateView` (via `v4-sdk-integration`). Uniswap quotes are the source of truth for sizing, valuation, and price conditions.
- **Token resolution**: resolve symbols to addresses from the selected target-chain template and its token source. Do not maintain a local registry.
- **Discovery and market data helpers**: reuse the `swap-planner` data-provider patterns (uniswap-driver) when broader token data is needed.

Do not call venue-specific APIs or non-Uniswap price feeds for execution data. If a strategy condition needs market data Uniswap does not expose (for example historical OHLC candles), treat that data source as unavailable rather than introducing an external dependency.

## Restrictions and Disclaimers

Some real world assets (RWAs) may enforce transfer restrictions at the token level, so a swap can revert at transfer time even when the router accepts it. Skills must:

1. Handle transfer-restriction reverts gracefully and report them.
2. Not assume a pool-level or router-level allowlist exists.
3. Surface the disclaimers in the repo root `DISCLAIMER.md`.
4. Respect equity market hours; some RWAs may have off-hours liquidity limits.
