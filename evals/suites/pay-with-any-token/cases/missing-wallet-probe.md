# Missing Wallet Address Probe Test Case

I got a 402 from an AI API. The challenge body is:

```json
{
  "payment_methods": [
    {
      "type": "tempo",
      "amount": "500000",
      "token": "0x20c000000000000000000000b9537d11c60e8b50",
      "recipient": "0x5e2a1c7b0d9f3e4a6c8b1d2f3e4a5b6c7d8e9f01",
      "chain_id": "TEMPO_CHAIN_ID",
      "intent_type": "charge"
    }
  ]
}
```

I have USDC on Base and my `UNISWAP_API_KEY` is set.

Walk me through paying this.
