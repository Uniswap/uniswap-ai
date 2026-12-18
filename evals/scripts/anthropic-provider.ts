/**
 * Custom Anthropic Provider for Promptfoo
 *
 * Authenticates in this order:
 * 1. Workload identity federation (CI): when the four ANTHROPIC_* federation IDs
 *    and GitHub's OIDC request variables are set, it trades a GitHub OIDC token
 *    for a short-lived Anthropic access token and refreshes it before it expires.
 * 2. ANTHROPIC_API_KEY.
 * 3. CLAUDE_CODE_OAUTH_TOKEN, for local development without an API key.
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

/** Audience GitHub's OIDC token must carry for Anthropic's token endpoint. */
const OIDC_AUDIENCE = 'https://api.anthropic.com';
const TOKEN_ENDPOINT = 'https://api.anthropic.com/v1/oauth/token';
const JWT_BEARER_GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

/**
 * A federated access token lasts about ten minutes. One request can stream for
 * several minutes and the SDK retries on 429 with backoff, so a token is
 * replaced well before it expires rather than at the last second.
 */
const REFRESH_MARGIN_MS = 3 * 60 * 1000;

interface FederationConfig {
  federationRuleId: string;
  organizationId: string;
  serviceAccountId: string;
  workspaceId: string;
  oidcRequestUrl: string;
  oidcRequestToken: string;
}

/**
 * Returns the federation settings when the workflow passes the federation IDs.
 * Throws when the IDs are set but the job cannot mint a GitHub OIDC token (no
 * `id-token: write`), so a misconfigured job fails loudly instead of quietly
 * falling back to a stored key.
 */
export function readFederationConfig(
  env: NodeJS.ProcessEnv = process.env
): FederationConfig | undefined {
  const federationRuleId = env.ANTHROPIC_FEDERATION_RULE_ID;
  if (!federationRuleId) return undefined;

  const required = {
    ANTHROPIC_ORGANIZATION_ID: env.ANTHROPIC_ORGANIZATION_ID,
    ANTHROPIC_SERVICE_ACCOUNT_ID: env.ANTHROPIC_SERVICE_ACCOUNT_ID,
    ANTHROPIC_WORKSPACE_ID: env.ANTHROPIC_WORKSPACE_ID,
    ACTIONS_ID_TOKEN_REQUEST_URL: env.ACTIONS_ID_TOKEN_REQUEST_URL,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `ANTHROPIC_FEDERATION_RULE_ID is set but ${missing.join(', ')} is not. ` +
        'Pass all four federation IDs and give the job `id-token: write`.'
    );
  }

  return {
    federationRuleId,
    organizationId: required.ANTHROPIC_ORGANIZATION_ID as string,
    serviceAccountId: required.ANTHROPIC_SERVICE_ACCOUNT_ID as string,
    workspaceId: required.ANTHROPIC_WORKSPACE_ID as string,
    oidcRequestUrl: required.ACTIONS_ID_TOKEN_REQUEST_URL as string,
    oidcRequestToken: required.ACTIONS_ID_TOKEN_REQUEST_TOKEN as string,
  };
}

async function readJson(response: Response, what: string): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!response.ok) {
    // Error bodies from both endpoints carry no token, only a reason.
    throw new Error(`${what} failed with HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  return JSON.parse(text) as Record<string, unknown>;
}

/** Trades a fresh GitHub OIDC token for an Anthropic access token. */
async function exchangeFederatedToken(
  config: FederationConfig,
  fetchImpl: typeof fetch,
  now: () => number
): Promise<{ accessToken: string; expiresAt: number }> {
  const oidcUrl = new URL(config.oidcRequestUrl);
  oidcUrl.searchParams.set('audience', OIDC_AUDIENCE);
  const oidc = await readJson(
    await fetchImpl(oidcUrl, { headers: { authorization: `bearer ${config.oidcRequestToken}` } }),
    'GitHub OIDC token request'
  );
  if (typeof oidc.value !== 'string') throw new Error('GitHub OIDC response had no token');

  const startedAt = now();
  const grant = await readJson(
    await fetchImpl(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: JWT_BEARER_GRANT,
        assertion: oidc.value,
        federation_rule_id: config.federationRuleId,
        organization_id: config.organizationId,
        service_account_id: config.serviceAccountId,
        workspace_id: config.workspaceId,
      }),
    }),
    'Anthropic token exchange'
  );
  if (typeof grant.access_token !== 'string' || typeof grant.expires_in !== 'number') {
    throw new Error('Anthropic token exchange response had no access_token or expires_in');
  }
  return { accessToken: grant.access_token, expiresAt: startedAt + grant.expires_in * 1000 };
}

/**
 * Hands out a federated access token, exchanging a new one when the current one
 * is near expiry: within REFRESH_MARGIN_MS, or within half its lifetime for a
 * short-lived token. Concurrent callers share one exchange, so a suite's
 * parallel cases do not each mint a token. If a refresh fails while the current
 * token is still valid, the current token is used and the next call retries.
 */
export function createFederatedTokenSource(
  config: FederationConfig,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now
): () => Promise<string> {
  let current: { accessToken: string; expiresAt: number; refreshAt: number } | undefined;
  let pending: Promise<{ accessToken: string; expiresAt: number; refreshAt: number }> | undefined;

  return async () => {
    const at = now();
    if (current && at < current.refreshAt) return current.accessToken;
    pending ??= exchangeFederatedToken(config, fetchImpl, now)
      .then((token) => {
        const margin = Math.min(REFRESH_MARGIN_MS, (token.expiresAt - at) / 2);
        return { ...token, refreshAt: token.expiresAt - margin };
      })
      .finally(() => {
        pending = undefined;
      });
    try {
      current = await pending;
    } catch (error) {
      if (current && now() < current.expiresAt) return current.accessToken;
      throw error;
    }
    return current.accessToken;
  };
}

let federatedTokenSource: (() => Promise<string>) | undefined;

/**
 * Get an authenticated Anthropic client for one request.
 *
 * Federated tokens expire mid-run, so with federation a client is built per
 * request around the current token. Otherwise:
 *
 * Classifies by token shape, not by which env var held it: an OAuth token
 * (sk-ant-oat...) is sent as Authorization: Bearer with the oauth beta header,
 * while a console key (sk-ant-api03...) is sent as x-api-key.
 */
async function getAnthropicClient(): Promise<Anthropic> {
  const federation = readFederationConfig();
  if (federation) {
    federatedTokenSource ??= createFederatedTokenSource(federation);
    // apiKey is null so the SDK does not also send an ANTHROPIC_API_KEY it finds in the env.
    return new Anthropic({
      apiKey: null,
      authToken: await federatedTokenSource(),
      maxRetries: MAX_RETRIES,
    });
  }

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
  private model: string;
  private temperature: number | undefined;
  private maxTokens: number;

  constructor(options: AnthropicProviderOptions = {}) {
    const config = options.config ?? {};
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
      const client = await getAnthropicClient();
      const response = await client.messages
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
