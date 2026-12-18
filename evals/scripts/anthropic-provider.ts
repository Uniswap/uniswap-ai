/**
 * Custom Anthropic Provider for Promptfoo
 *
 * Supports both ANTHROPIC_API_KEY and CLAUDE_CODE_OAUTH_TOKEN authentication.
 * This provider wraps the Anthropic SDK to enable authentication via Claude Code's
 * OAuth token for local development without requiring a separate API key.
 *
 * Auth shape matters: a console API key (sk-ant-api03...) authenticates via the
 * x-api-key header (the SDK's `apiKey` option). An OAuth token (sk-ant-oat..., the
 * CLAUDE_CODE_OAUTH_TOKEN local-dev credential) is rejected as x-api-key (HTTP 401);
 * it must be sent as Authorization: Bearer (the SDK's `authToken` option) together
 * with the `anthropic-beta: oauth-2025-04-20` header. The provider detects the token
 * shape and wires up the correct path.
 *
 * Usage in a suite's promptfoo.yaml (as the provider under test and as the
 * llm-rubric judge):
 *   providers:
 *     - id: file://../../scripts/anthropic-provider.ts
 *   ...
 *       provider: file://../../scripts/anthropic-provider.ts
 *
 * Claude Sonnet 5.5 and later reject a non-default `temperature` and always
 * think, so temperature is sent only when a suite sets one explicitly, the
 * request streams (thinking plus a long answer can run past the non-streaming
 * request limit), and the output is the concatenated text blocks only.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { ApiProvider, ProviderResponse, CallApiContextParams } from 'promptfoo';

interface AnthropicProviderConfig {
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

/**
 * promptfoo constructs a file:// provider with its whole provider entry
 * (`{ id, config, ... }`), not with the `config` block alone.
 */
interface AnthropicProviderOptions {
  id?: string;
  config?: AnthropicProviderConfig;
}

/** The model every suite runs against, as subject and as judge, unless a suite overrides it. */
export const DEFAULT_MODEL = 'claude-sonnet-5-5';

/** OAuth tokens (sk-ant-oat...) must use Bearer auth + the oauth beta header, not x-api-key. */
const OAUTH_TOKEN_PREFIX = 'sk-ant-oat';
const OAUTH_BETA_HEADER = 'oauth-2025-04-20';

/**
 * A full run fans out across every suite at once and can hit the account's rate
 * limit. The SDK backs off on 429 and honors retry-after, so give it more tries
 * than its default of 2 before a case errors out with no verdict.
 */
const MAX_RETRIES = 6;

/**
 * Get authenticated Anthropic client
 * Supports both ANTHROPIC_API_KEY and CLAUDE_CODE_OAUTH_TOKEN.
 *
 * Classifies by token shape, not by which env var held it: an OAuth token
 * (sk-ant-oat...) is sent as Authorization: Bearer with the oauth beta header,
 * while a console key (sk-ant-api03...) is sent as x-api-key.
 */
function getAnthropicClient(): Anthropic {
  // Prefer the console API key. CI sets both secrets, and requests sent with the
  // subscription OAuth token are rate limited on every call, which errored every
  // case in any suite that used this provider. The OAuth token is the fallback
  // for local development without an API key. `||` skips a secret that CI
  // exports as an empty string.
  const token = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN;

  if (!token) {
    throw new Error(
      'Authentication required: Set ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN environment variable'
    );
  }

  if (token.startsWith(OAUTH_TOKEN_PREFIX)) {
    // Bearer path. apiKey is explicitly null so the SDK does not also auto-load
    // ANTHROPIC_API_KEY and send x-api-key, which the API rejects alongside Bearer.
    return new Anthropic({
      apiKey: null,
      authToken: token,
      defaultHeaders: { 'anthropic-beta': OAUTH_BETA_HEADER },
      maxRetries: MAX_RETRIES,
    });
  }

  return new Anthropic({ apiKey: token, maxRetries: MAX_RETRIES });
}

/**
 * Model pricing per 1M tokens (as of Aug 2026)
 * Source: https://platform.claude.com/docs/en/about-claude/pricing
 */
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-opus-4-5-20251101': { input: 5, output: 25 },
  'claude-haiku-4-5-20251001': { input: 1, output: 5 },
};

/**
 * Get pricing for a model, with fallback to Sonnet pricing
 */
function getModelPricing(model: string): { input: number; output: number } {
  return MODEL_PRICING[model] ?? MODEL_PRICING[DEFAULT_MODEL];
}

/**
 * Custom Anthropic provider for Promptfoo evaluations
 */
export class AnthropicProvider implements ApiProvider {
  private client: Anthropic;
  private model: string;
  private temperature: number | undefined;
  private maxTokens: number;

  constructor(options: AnthropicProviderOptions = {}) {
    const config = options.config ?? {};
    this.client = getAnthropicClient();
    this.model = config.model ?? DEFAULT_MODEL;
    this.temperature = config.temperature;
    // Room for adaptive thinking plus a detailed answer: a truncated response
    // starves the correctness/completeness rubrics and flakes the eval, and a
    // truncated judge verdict fails to parse. Not higher: the API reserves the
    // full ceiling against the output-tokens-per-minute limit on every request.
    this.maxTokens = config.maxTokens ?? 16000;
  }

  id(): string {
    return `anthropic:${this.model}`;
  }

  async callApi(prompt: string, _context?: CallApiContextParams): Promise<ProviderResponse> {
    try {
      const response = await this.client.messages
        .stream({
          model: this.model,
          max_tokens: this.maxTokens,
          ...(this.temperature === undefined ? {} : { temperature: this.temperature }),
          messages: [
            {
              role: 'user',
              content: prompt,
            },
          ],
        })
        .finalMessage();

      if (response.stop_reason === 'refusal') {
        return {
          output: '',
          error: `Model refused the request (stop_reason: refusal)`,
          tokenUsage: { total: 0, prompt: 0, completion: 0 },
        };
      }

      const output = response.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('\n\n');

      // Calculate cost based on token usage and model-specific pricing
      const pricing = getModelPricing(this.model);
      const inputCost = (response.usage.input_tokens / 1_000_000) * pricing.input;
      const outputCost = (response.usage.output_tokens / 1_000_000) * pricing.output;
      const totalCost = inputCost + outputCost;

      return {
        output,
        tokenUsage: {
          total: response.usage.input_tokens + response.usage.output_tokens,
          prompt: response.usage.input_tokens,
          completion: response.usage.output_tokens,
        },
        cost: totalCost,
        cached: false,
        logProbs: undefined,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[anthropic-provider] ${this.model}: ${message}`);
      return {
        output: '',
        error: message,
        tokenUsage: { total: 0, prompt: 0, completion: 0 },
      };
    }
  }
}

/**
 * Factory function for creating provider instances
 * Called by Promptfoo when loading the provider
 */
export default function createProvider(options: AnthropicProviderOptions = {}): AnthropicProvider {
  return new AnthropicProvider(options);
}
