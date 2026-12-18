---
title: Swap Integration
order: 6
---

# Swap Integration

Run Uniswap swaps with the `uni` CLI, and integrate them into frontends, backends, and smart contracts using the Trading API, Universal Router SDK, or direct contract calls.

## Invocation

```text
/swap-integration
```

Or describe your requirements naturally:

```text
Swap 0.1 ETH for USDC on Base
Help me add Uniswap swap functionality to my Next.js app
```

## What It Does

This skill helps you:

- **Run swaps with the `uni` CLI**: quote, preview, and execute only after you confirm
- **Choose the right integration method**: `uni` CLI, Trading API, Universal Router SDK, or direct smart contract calls
- **Build swap flows**: Frontend React hooks, backend Node.js scripts, and Solidity integrations
- **Handle Permit2**: Signature-based approvals, legacy approvals, and the rules for including permit data
- **Avoid common pitfalls**: Null field handling, swap request body format, pre-broadcast validation, and L2 WETH handling

## Quick Decision Guide

| Doing...                                      | Use This Method                                |
| --------------------------------------------- | ---------------------------------------------- |
| Swapping tokens for the user right now        | `uni` CLI                                      |
| Shell script, scheduled job, or swapping bot  | `uni` CLI with `--format json`                 |
| Frontend with React/Next.js (user's wallet)   | Trading API                                    |
| Token that trades through a permissioned pool | Trading API (`uni` does not support these yet) |
| Smart account (ERC-4337) or custom signer     | Trading API                                    |
| Smart contract integration                    | Universal Router direct calls                  |
| Need full control over transaction encoding   | Universal Router SDK                           |

## Integration Methods

### uni CLI (Preferred)

Uniswap's swap CLI, installed from [Uniswap/uni-cli-releases](https://github.com/Uniswap/uni-cli-releases). `uni quote` prices a swap, `uni swap` previews it for the configured wallet, and `uni swap --execute` signs and sends it, handling approval, Permit2, UniswapX, and cross-chain routes. The skill checks every argument before it builds a command, and never adds `--execute` until the user has confirmed the preview (the one exception is a trading-tools bot in an autonomous mode the user turned on, with spend caps).

### Trading API

For code that ships swaps, and the fallback when `uni` cannot run. REST API with a 3-step flow: `check_approval` -> `quote` -> `swap`. Handles routing optimization automatically across all Uniswap protocol versions. Tokens that trade through a permissioned pool add a `permissions` pre-check ahead of those three.

### Universal Router SDK

Direct SDK usage with `@uniswap/universal-router-sdk` for full control over transaction construction, including manual command building with `RoutePlanner`.

### Smart Contract Integration

On-chain Solidity contracts calling the Universal Router's `execute()` function with encoded commands for DeFi composability.

## Routing Types

| Type     | Description                             | Chains                             |
| -------- | --------------------------------------- | ---------------------------------- |
| CLASSIC  | Standard AMM swap through Uniswap pools | All supported chains               |
| DUTCH_V2 | UniswapX Dutch auction V2               | Ethereum, Arbitrum, Base, Unichain |
| PRIORITY | MEV-protected priority order            | Base, Unichain                     |
| WRAP     | ETH to WETH conversion                  | All                                |
| UNWRAP   | WETH to ETH conversion                  | All                                |

Additional types include DUTCH_V3, DUTCH_LIMIT, LIMIT_ORDER, BRIDGE, and QUICKROUTE.

## Key Topics Covered

- Installing and driving the `uni` CLI, and when to fall back to the Trading API
- Trading API reference with request/response examples
- Required headers, including the `X-Agent-Info` attribution header
- Permissioned pools: the `permissions` pre-check, gating submission on the KYC call to action, and the Universal Router 2.2.0 floor
- Universal Router command encoding and SDK patterns
- Permit2 integration (SignatureTransfer and AllowanceTransfer modes)
- UniswapX auction types by chain (Exclusive Dutch, Open Dutch, Priority Gas)
- ERC-4337 smart account integration
- Rate limiting and retry strategies
- Contract addresses for all supported chains

## Related Resources

- [uni CLI releases](https://github.com/Uniswap/uni-cli-releases) - Install script and changelog
- [Uniswap Trading Plugin](/plugins/uniswap-trading) - Parent plugin
- [viem Integration](/skills/viem-integration) - Prerequisite EVM blockchain setup
- [Universal Router GitHub](https://github.com/Uniswap/universal-router) - Source code
- [Uniswap Docs](https://docs.uniswap.org) - Official documentation
- [Uniswap API Docs](https://api-docs.uniswap.org/introduction) - Official API documentation
