import { describe, expect, it } from 'vitest';
import {
  chooseProbeModel,
  detectAgentProviderProtocols,
  discoverAgentProviderModels,
  parseModelIds,
  testAgentProviderModels,
} from '@/agent-harness/provider-discovery';

type CapturedRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function headersRecord(input: HeadersInit | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  new Headers(input).forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
}

describe('agent provider protocol and model discovery', () => {
  it('detects the protocol whose endpoint accepts the request and normalizes a /v1 base URL', async () => {
    const requests: CapturedRequest[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = headersRecord(init?.headers);
      requests.push({
        url,
        method: init?.method ?? 'GET',
        headers,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (url === 'https://relay.example.com/v1/models') {
        return jsonResponse(200, {
          data: [
            { id: 'text-embedding-3-small' },
            { id: 'claude-3-5-haiku-20241022' },
            { id: 'claude-sonnet-4-20250514' },
          ],
        });
      }
      if (url === 'https://relay.example.com/v1/messages') {
        if (headers['x-api-key'] !== 'sk-test' || headers['anthropic-version'] !== '2023-06-01') {
          return jsonResponse(401, { error: { message: 'bad key' } });
        }
        const body = JSON.parse(String(init?.body));
        expect(body.model).toBe('claude-3-5-haiku-20241022');
        expect(body.max_tokens).toBe(1);
        expect(body.messages).toEqual([{ role: 'user', content: 'hi' }]);
        return jsonResponse(200, { id: 'msg_1', content: [] });
      }
      return jsonResponse(404, { error: { message: 'not found' } });
    }) as typeof fetch;

    const result = await detectAgentProviderProtocols({
      baseUrl: 'https://relay.example.com',
      apiKey: 'sk-test',
      fetchImpl,
    });

    expect(result.recommendedProtocol).toBe('anthropic-messages');
    expect(result.normalizedBaseUrl).toBe('https://relay.example.com/v1');
    expect(result.probeModel).toBe('claude-3-5-haiku-20241022');
    expect(result.models).toContain('claude-3-5-haiku-20241022');
    expect(result.probes.map((probe) => [probe.protocol, probe.status])).toEqual([
      ['chat-completions', 'not_found'],
      ['responses', 'not_found'],
      ['anthropic-messages', 'ok'],
    ]);
    expect(requests.some((request) => request.url === 'https://relay.example.com/v1/chat/completions')).toBe(true);
    expect(requests.some((request) => request.url === 'https://relay.example.com/v1/responses')).toBe(true);
  });

  it('reports an auth failure without recommending a protocol', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/models')) return jsonResponse(401, { error: { message: 'unauthorized' } });
      if (url.endsWith('/responses')) {
        return jsonResponse(401, { error: { message: 'invalid api key' } });
      }
      if (url.endsWith('/chat/completions')) {
        return new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return jsonResponse(404, { error: { message: 'not found' } });
    }) as typeof fetch;

    const result = await detectAgentProviderProtocols({
      baseUrl: 'https://relay.example.com/v1',
      apiKey: 'sk-test',
      fetchImpl,
    });

    expect(result.recommendedProtocol).toBeNull();
    expect(result.normalizedBaseUrl).toBeNull();
    expect(result.probes.find((probe) => probe.protocol === 'chat-completions')?.status).toBe('not_found');
    expect(result.probes.find((probe) => probe.protocol === 'responses')?.status).toBe('auth');
    expect(result.probes.find((probe) => probe.protocol === 'responses')?.error).toBe('invalid api key');
  });

  it('discovers models with protocol-specific auth headers and normalizes model ids', async () => {
    let seenHeaders: Record<string, string> = {};
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders = headersRecord(init?.headers);
      return jsonResponse(200, {
        models: [
          { name: 'models/gemini-2.5-flash' },
          'claude-sonnet-4',
          { id: 'claude-sonnet-4' },
          { id: 'bad id with spaces' },
        ],
      });
    }) as typeof fetch;

    const result = await discoverAgentProviderModels({
      baseUrl: 'https://relay.example.com/v1',
      protocol: 'anthropic-messages',
      apiKey: 'sk-test',
      fetchImpl,
    });

    expect(seenHeaders['x-api-key']).toBe('sk-test');
    expect(seenHeaders['anthropic-version']).toBe('2023-06-01');
    expect(seenHeaders.authorization).toBeUndefined();
    expect(result.models).toEqual(['gemini-2.5-flash', 'claude-sonnet-4']);
    expect(result.normalizedBaseUrl).toBe('https://relay.example.com/v1');
    expect(result.error).toBeNull();
  });

  it('falls back to the next candidate base URL when /models is unavailable on the first one', async () => {
    const tried: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      tried.push(url);
      if (url === 'https://relay.example.com/models') return jsonResponse(404, {});
      if (url === 'https://relay.example.com/v1/models') {
        return jsonResponse(200, { data: [{ id: 'gpt-4o-mini' }] });
      }
      return jsonResponse(404, {});
    }) as typeof fetch;

    const result = await discoverAgentProviderModels({
      baseUrl: 'https://relay.example.com',
      protocol: 'chat-completions',
      apiKey: 'sk-test',
      fetchImpl,
    });

    expect(tried).toEqual([
      'https://relay.example.com/models',
      'https://relay.example.com/v1/models',
    ]);
    expect(result.models).toEqual(['gpt-4o-mini']);
    expect(result.normalizedBaseUrl).toBe('https://relay.example.com/v1');
  });

  it('tests candidate models with minimal requests and returns per-model results', async () => {
    const bodies: Record<string, unknown> = {};
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const model = String(body.model);
      bodies[model] = body;
      if (model === 'good-model') return jsonResponse(200, { id: 'ok' });
      return jsonResponse(400, { error: { message: 'model not available' } });
    }) as typeof fetch;

    const results = await testAgentProviderModels({
      baseUrl: 'https://relay.example.com/v1',
      protocol: 'responses',
      apiKey: 'sk-test',
      models: ['good-model', 'bad-model', 'good-model'],
      fetchImpl,
    });

    expect(results).toHaveLength(2);
    expect(results.find((result) => result.model === 'good-model')).toMatchObject({
      ok: true,
      httpStatus: 200,
      error: null,
    });
    expect(results.find((result) => result.model === 'bad-model')).toMatchObject({
      ok: false,
      httpStatus: 400,
      error: 'model not available',
    });
    expect(bodies['good-model']).toEqual({
      model: 'good-model',
      input: 'hi',
      stream: false,
    });
  });

  it('parses common model list shapes and chooses cheap chat-capable probe models', () => {
    expect(parseModelIds({ result: { data: [{ id: 'models/foo' }] } })).toEqual(['foo']);
    expect(parseModelIds(['bar', { model: 'baz' }])).toEqual(['bar', 'baz']);
    expect(chooseProbeModel(
      ['text-embedding-3-small', 'gpt-4.1', 'gpt-4.1-mini'],
      'responses',
    )).toBe('gpt-4.1-mini');
    expect(chooseProbeModel(
      ['claude-sonnet-4', 'claude-3-5-haiku-20241022'],
      'anthropic-messages',
    )).toBe('claude-3-5-haiku-20241022');
  });
});