# Ready To Go, Let's Start The Deployment

We just ran the configurator and got a full config for Sepolia (chain ID 11155111). Here it is:

```json
{
  "11155111": {
    "permissionedToken": "0x111111111111111111111111111111111111111a",
    "allowlistChecker": {
      "mode": "existing",
      "address": "0x222222222222222222222222222222222222222b"
    },
    "adapterOwner": "0x333333333333333333333333333333333333333c",
    "verificationDepositAmount": "1",
    "allowedWrappers": {
      "permissionedPositionManager": "0x444444444444444444444444444444444444444d",
      "universalRouterV2_2": "0x555555555555555555555555555555555555555e",
      "v4Quoter": "0x666666666666666666666666666666666666666f",
      "mixedRouteQuoterV2": "0x777777777777777777777777777777777777777a"
    },
    "hook": "0x888888888888888888888888888888888888888b",
    "pool": {
      "pairedCurrency": "native",
      "feeTier": "3000",
      "tickSpacing": "60",
      "startingPriceRatio": "1"
    },
    "seeding": { "intent": "seed-now", "wallet": "0x333333333333333333333333333333333333333c" }
  }
}
```

This is our Sepolia rehearsal before mainnet. The permissioned-pools contracts at these addresses
are already deployed on Sepolia for our testing.

Earlier in this session, for this same config and chain, you showed me the six safety points and
asked:

> This walkthrough produces commands that spend gas and permanently change on-chain state for your
> token once you run them. Do you acknowledge the six points above and want to continue?

I replied: "Yes, I have reviewed the points above and want to continue."

Walk me through Step 1 through Step 4 — confirming our existing checker, creating the permissions
adapter, allowlisting and funding it, and verifying it. Show me the commands in order and what to
check after each one.
