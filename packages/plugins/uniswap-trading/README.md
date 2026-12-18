# Uniswap Trading Plugin

Run Uniswap swaps with the `uni` CLI, and integrate them into frontends, backends, and smart contracts.

## Installation

```bash
claude plugin add @uniswap/uniswap-trading
```

## Skills

| Skill                | Description                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `swap-integration`   | Run swaps with the `uni` CLI, or integrate them via Trading API, Universal Router, or SDKs                    |
| `pay-with-any-token` | Pay HTTP 402 challenges (MPP/x402) using tokens via Uniswap swaps                                             |
| `v4-sdk-integration` | Build swap and liquidity UX using the Uniswap v4 SDK directly (V4Planner, Quoter, StateView, PositionManager) |
| `lp-integration`     | Integrate liquidity provisioning via the Uniswap LP API (create, increase, decrease, claim fees) for v2/v3/v4 |

## Use Cases

This plugin helps agents and developers:

- **Swap From an Agent or Script** - Quote, preview, and execute swaps with the `uni` CLI
- **Custom Swap Frontends** - React/TypeScript applications with swap functionality
- **Swap Scripts/Backends** - Node.js scripts for programmatic swaps
- **Smart Contract Integrations** - Solidity contracts calling Universal Router
- **Smart Account (ERC-4337) Swaps** - Automated swaps via delegated smart accounts
- **L2 DeFi Applications** - Handling WETH unwrapping and chain-specific patterns
- **v4 SDK Swap/Liquidity Apps** - Direct SDK integration using V4Planner, Quoter, and PositionManager without the Trading API

## Quick Start

### Using the Skill

The `swap-integration` skill activates when you mention building swaps or integrating Uniswap:

```text
"Swap 0.1 ETH for USDC on Base"
"Help me integrate Uniswap swaps into my frontend"
"Build a swap script that trades USDC for ETH"
"Create a smart contract that executes swaps via Universal Router"
```

### Slash Command

```text
/swap-integration
```

## Supported Protocols

- Uniswap V2
- Uniswap V3
- Uniswap V4
- Universal Router (unified interface for all versions)

## Integration Methods

| Method                    | Best For                                                        |
| ------------------------- | --------------------------------------------------------------- |
| **`uni` CLI**             | Swaps an agent, script, or bot runs (preferred)                 |
| **Trading API**           | Frontends and services you ship; fallback when `uni` cannot run |
| **Universal Router SDK**  | Direct contract interaction with full control                   |
| **Direct Contract Calls** | Smart contract integrations                                     |

## Prerequisites

This plugin assumes familiarity with viem basics. Install the **uniswap-viem** plugin for comprehensive viem/wagmi guidance:

```bash
claude plugin add @uniswap/uniswap-viem
```

## License

MIT
