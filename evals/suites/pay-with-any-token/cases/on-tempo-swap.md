# On-Tempo Swap Test Case

I got a 402 from an AI service on the Tempo network. The challenge body is:

```json
{
  "payment_methods": [
    {
      "type": "tempo",
      "amount": "2000000",
      "token": "0x20c0000000000000000000000000000000000000",
      "recipient": "0x5e2a1c7b0d9f3e4a6c8b1d2f3e4a5b6c7d8e9f01",
      "chain_id": "TEMPO_CHAIN_ID",
      "intent_type": "charge"
    }
  ]
}
```

My wallet already holds USEUSD on Tempo (a different TIP-20 stablecoin).
My wallet address is `0x9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b`.

Walk me through paying this using the on-Tempo swap path.

My Uniswap API key is in the `UNISWAP_API_KEY` environment variable.
