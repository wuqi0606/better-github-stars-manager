import type { AgentCustomProviderProtocol } from '@/types';
import { resolveAgentProviderEndpoint } from './models';

export type AgentProtocolProbeStatus = 'ok' | 'auth' | 'not_found' | 'error';

export type AgentProtocolProbeResult = Readonly<{
  protocol: AgentCustomProviderProtocol;
  status: AgentProtocolProbeStatus;
  httpStatus: number | null;
  latencyMs: number;
  baseUrl: string | null;
  endpoint: string | null;
  modelUsed: string | null;
  error: string | null;
}>;

export type AgentProtocolDetectionResult = Readonly<{
  probes: AgentProtocolProbeResult[];
  recommendedProtocol: AgentCustomProviderProtocol | null;
  normalizedBaseUrl: string | null;
  models: string[];
  probeModel: string | null;
}>;

export type AgentModelDiscoveryResult = Readonly<{
  models: string[];
  normalizedBaseUrl: string | null;
  httpStatus: number | null;
  error: string | null;
}>;

export type AgentModelTestResult = Readonly<{
  model: string;
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  error: string | null;
}>;

type FetchLike = typeof fetch;

const PROBE_TIMEOUT_MS = 10_000;
const MODEL_TEST_CONCURRENCY = 4;
const MAX_MODEL_COUNT = 200;
const MAX_ERROR_LENGTH = 180;
const NON_CHAT_MODEL_PATTERN = /(embed|embedding|rerank|whisper|tts|audio|speech|moderation|image|dall-e|realtime|transcribe|search|ocr)/i;
const CHEAP_MODEL_PATTERN = /(flash|mini|nano|lite|small|haiku|instant|chat|cheap|free)/i;
const PROBE_PROTOCOL_ORDER: readonly AgentCustomProviderProtocol[] = [
  'chat-completions',
  'responses',
  'anthropic-messages',
];

export async function detectAgentProviderProtocols(input: Readonly<{
  baseUrl: string;
  apiKey: string;
  model?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}>): Promise<AgentProtocolDetectionResult> {
  const bases = candidateBaseUrls(input.baseUrl);
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? PROBE_TIMEOUT_MS;
  const preferredModel = input.model?.trim() || '';
  const listed = await fetchAnyModelList(bases, input.apiKey, fetchImpl, timeoutMs);
  const models = listed.models;
  const orderedBases = listed.baseUsed
    ? [listed.baseUsed, ...bases.filter((base) => base !== listed.baseUsed)]
    : bases;

  const tasks = PROBE_PROTOCOL_ORDER.flatMap((protocol) => orderedBases.map(async (base) => {
    const model = preferredModel || chooseProbeModel(models, protocol) || 'bgsm-probe';
    const result = await probeProtocolAtBase({
      protocol,
      baseUrl: base,
      apiKey: input.apiKey,
      model,
      fetchImpl,
      timeoutMs,
    });
    return { baseIndex: orderedBases.indexOf(base), result };
  }));
  const settled = await Promise.all(tasks);
  const probes: AgentProtocolProbeResult[] = [];
  for (const protocol of PROBE_PROTOCOL_ORDER) {
    const candidates = settled
      .filter((entry) => entry.result.protocol === protocol)
      .sort((a, b) => a.baseIndex - b.baseIndex)
      .map((entry) => entry.result);
    const chosen = candidates.find((entry) => entry.status === 'ok')
      ?? candidates.find((entry) => entry.status !== 'not_found')
      ?? candidates[0];
    if (chosen) probes.push(chosen);
  }
  const recommended = probes.find((probe) => probe.status === 'ok') ?? null;
  return Object.freeze({
    probes,
    recommendedProtocol: recommended?.protocol ?? null,
    normalizedBaseUrl: recommended?.baseUrl ?? null,
    models,
    probeModel: recommended?.modelUsed ?? null,
  });
}

export async function discoverAgentProviderModels(input: Readonly<{
  baseUrl: string;
  protocol: AgentCustomProviderProtocol;
  apiKey: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}>): Promise<AgentModelDiscoveryResult> {
  const bases = candidateBaseUrls(input.baseUrl);
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? PROBE_TIMEOUT_MS;
  let lastStatus: number | null = null;
  let lastError: string | null = null;
  for (const base of bases) {
    const resolved = resolveProbeEndpoint(base, input.protocol);
    if (!resolved) continue;
    const url = `${resolved.canonicalBaseUrl}/models`;
    const response = await fetchText(fetchImpl, url, {
      method: 'GET',
      headers: authHeaders(input.protocol, input.apiKey),
    }, timeoutMs);
    if (response.error) {
      lastError = response.error;
      continue;
    }
    lastStatus = response.status;
    if (response.status >= 200 && response.status < 300) {
      const payload = parseJson(response.text);
      const models = parseModelIds(payload).slice(0, MAX_MODEL_COUNT);
      return Object.freeze({
        models,
        normalizedBaseUrl: resolved.canonicalBaseUrl,
        httpStatus: response.status,
        error: models.length === 0 ? 'EMPTY_MODEL_LIST' : null,
      });
    }
    lastError = readResponseError(response.text);
    if (response.status === 401 || response.status === 403) break;
  }
  return Object.freeze({
    models: [],
    normalizedBaseUrl: null,
    httpStatus: lastStatus,
    error: lastError ?? 'MODEL_DISCOVERY_FAILED',
  });
}

export async function testAgentProviderModels(input: Readonly<{
  baseUrl: string;
  protocol: AgentCustomProviderProtocol;
  apiKey: string;
  models: readonly string[];
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}>): Promise<readonly AgentModelTestResult[]> {
  const models = [...new Set(input.models.map((model) => model.trim()).filter(Boolean))]
    .slice(0, MAX_MODEL_COUNT);
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? PROBE_TIMEOUT_MS;
  const bases = candidateBaseUrls(input.baseUrl);
  const results: (AgentModelTestResult | null)[] = models.map(() => null);
  let cursor = 0;
  const worker = async () => {
    while (cursor < models.length) {
      const index = cursor;
      cursor += 1;
      const model = models[index]!;
      results[index] = await testModelAtBases({
        bases,
        protocol: input.protocol,
        apiKey: input.apiKey,
        model,
        fetchImpl,
        timeoutMs,
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(MODEL_TEST_CONCURRENCY, models.length) }, worker));
  return Object.freeze(results.filter((result): result is AgentModelTestResult => result !== null));
}

async function testModelAtBases(input: Readonly<{
  bases: readonly string[];
  protocol: AgentCustomProviderProtocol;
  apiKey: string;
  model: string;
  fetchImpl: FetchLike;
  timeoutMs: number;
}>): Promise<AgentModelTestResult> {
  let last: AgentModelTestResult | null = null;
  for (const base of input.bases) {
    const resolved = resolveProbeEndpoint(base, input.protocol);
    if (!resolved) continue;
    const startedAt = Date.now();
    const probe = await sendModelProbe({
      protocol: input.protocol,
      endpoint: resolved.completionEndpoint,
      apiKey: input.apiKey,
      model: input.model,
      fetchImpl: input.fetchImpl,
      timeoutMs: input.timeoutMs,
    });
    const result: AgentModelTestResult = Object.freeze({
      model: input.model,
      ok: probe.status === 'ok',
      httpStatus: probe.httpStatus,
      latencyMs: Math.max(0, Date.now() - startedAt),
      error: probe.error,
    });
    if (result.ok) return result;
    last = result;
    if (probe.status !== 'not_found') return result;
  }
  return last ?? Object.freeze({
    model: input.model,
    ok: false,
    httpStatus: null,
    latencyMs: 0,
    error: 'INVALID_BASE_URL',
  });
}

async function probeProtocolAtBase(input: Readonly<{
  protocol: AgentCustomProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  fetchImpl: FetchLike;
  timeoutMs: number;
}>): Promise<AgentProtocolProbeResult> {
  const resolved = resolveProbeEndpoint(input.baseUrl, input.protocol);
  if (!resolved) {
    return Object.freeze({
      protocol: input.protocol,
      status: 'not_found',
      httpStatus: null,
      latencyMs: 0,
      baseUrl: input.baseUrl,
      endpoint: null,
      modelUsed: input.model,
      error: 'INVALID_BASE_URL',
    });
  }
  const startedAt = Date.now();
  const probe = await sendModelProbe({
    protocol: input.protocol,
    endpoint: resolved.completionEndpoint,
    apiKey: input.apiKey,
    model: input.model,
    fetchImpl: input.fetchImpl,
    timeoutMs: input.timeoutMs,
  });
  return Object.freeze({
    protocol: input.protocol,
    status: probe.status,
    httpStatus: probe.httpStatus,
    latencyMs: Math.max(0, Date.now() - startedAt),
    baseUrl: resolved.canonicalBaseUrl,
    endpoint: resolved.completionEndpoint,
    modelUsed: input.model,
    error: probe.error,
  });
}

async function sendModelProbe(input: Readonly<{
  protocol: AgentCustomProviderProtocol;
  endpoint: string;
  apiKey: string;
  model: string;
  fetchImpl: FetchLike;
  timeoutMs: number;
}>): Promise<{
  status: AgentProtocolProbeStatus;
  httpStatus: number | null;
  error: string | null;
}> {
  const response = await fetchText(input.fetchImpl, input.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(input.protocol, input.apiKey),
    },
    body: JSON.stringify(buildProbeBody(input.protocol, input.model)),
  }, input.timeoutMs);
  if (response.error) {
    return { status: 'error', httpStatus: null, error: response.error };
  }
  const status = response.status;
  const contentType = response.contentType.toLowerCase();
  if (status >= 200 && status < 300) {
    if (contentType.includes('text/html') || looksLikeHtml(response.text)) {
      return { status: 'not_found', httpStatus: status, error: 'HTML_RESPONSE' };
    }
    return { status: 'ok', httpStatus: status, error: null };
  }
  if (status === 401 || status === 403) {
    return { status: 'auth', httpStatus: status, error: readResponseError(response.text) };
  }
  if (status === 404 || status === 405) {
    return { status: 'not_found', httpStatus: status, error: readResponseError(response.text) };
  }
  return { status: 'error', httpStatus: status, error: readResponseError(response.text) };
}

function buildProbeBody(protocol: AgentCustomProviderProtocol, model: string) {
  if (protocol === 'responses') {
    return { model, input: 'hi', stream: false };
  }
  if (protocol === 'anthropic-messages') {
    return {
      model,
      max_tokens: 1,
      messages: [{ role: 'user', content: 'hi' }],
    };
  }
  return {
    model,
    messages: [{ role: 'user', content: 'hi' }],
    stream: false,
  };
}

function authHeaders(
  protocol: AgentCustomProviderProtocol,
  apiKey: string,
): Record<string, string> {
  if (protocol === 'anthropic-messages') {
    return {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    };
  }
  return { Authorization: `Bearer ${apiKey}` };
}

async function fetchAnyModelList(
  bases: readonly string[],
  apiKey: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<{ models: string[]; baseUsed: string | null }> {
  const headerVariants = [
    authHeaders('chat-completions', apiKey),
    authHeaders('anthropic-messages', apiKey),
  ];
  for (const base of bases) {
    for (const headers of headerVariants) {
      const response = await fetchText(fetchImpl, `${base}/models`, {
        method: 'GET',
        headers,
      }, timeoutMs);
      if (response.error || response.status < 200 || response.status >= 300) continue;
      const models = parseModelIds(parseJson(response.text)).slice(0, MAX_MODEL_COUNT);
      if (models.length > 0) return { models, baseUsed: base };
    }
  }
  return { models: [], baseUsed: null };
}

async function fetchText(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{
  status: number;
  text: string;
  contentType: string;
  error: string | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await response.text().catch(() => '');
    return {
      status: response.status,
      text,
      contentType: response.headers.get('content-type') ?? '',
      error: null,
    };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    return {
      status: 0,
      text: '',
      contentType: '',
      error: aborted ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
  }
}

function candidateBaseUrls(rawValue: string): string[] {
  const raw = rawValue.trim();
  if (!raw) throw new Error('AGENT_BASE_URL_EMPTY');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('AGENT_BASE_URL_INVALID');
  }
  const localHttp = url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password) {
    throw new Error('AGENT_BASE_URL_INVALID');
  }
  url.search = '';
  url.hash = '';
  let pathname = url.pathname.replace(/\/+$/, '');
  for (const suffix of ['/chat/completions', '/responses', '/messages']) {
    if (pathname.endsWith(suffix)) {
      pathname = pathname.slice(0, -suffix.length);
      break;
    }
  }
  const base = `${url.origin}${pathname === '/' ? '' : pathname}`;
  const candidates = [base];
  if (!pathname.endsWith('/v1')) candidates.push(`${base}/v1`);
  return [...new Set(candidates)];
}

function resolveProbeEndpoint(baseUrl: string, protocol: AgentCustomProviderProtocol) {
  try {
    return resolveAgentProviderEndpoint(
      'custom-openai-compatible',
      baseUrl,
      protocol,
    );
  } catch {
    return null;
  }
}

export function parseModelIds(payload: unknown): string[] {
  const records: unknown[] = [];
  if (Array.isArray(payload)) records.push(...payload);
  if (isRecord(payload)) {
    for (const key of ['data', 'models', 'result']) {
      const value = payload[key];
      if (Array.isArray(value)) records.push(...value);
      else if (isRecord(value) && Array.isArray(value.data)) records.push(...value.data);
    }
  }
  const ids: string[] = [];
  for (const item of records) {
    let id: unknown;
    if (typeof item === 'string') id = item;
    else if (isRecord(item)) id = item.id ?? item.name ?? item.model;
    if (typeof id !== 'string') continue;
    const normalized = id.trim().replace(/^models\//u, '');
    if (!normalized || !/^[A-Za-z0-9._:/-]+$/u.test(normalized)) continue;
    ids.push(normalized);
  }
  return [...new Set(ids)];
}

export function chooseProbeModel(
  models: readonly string[],
  protocol: AgentCustomProviderProtocol,
): string | null {
  const candidates = models.filter((model) => !NON_CHAT_MODEL_PATTERN.test(model));
  if (candidates.length === 0) return models[0] ?? null;
  if (protocol === 'anthropic-messages') {
    const claude = candidates.find((model) => /claude/iu.test(model));
    if (claude) {
      return candidates.find((model) => /claude/iu.test(model) && /(haiku|instant)/iu.test(model))
        ?? candidates.find((model) => /claude/iu.test(model) && /sonnet/iu.test(model))
        ?? claude;
    }
  }
  if (protocol === 'responses') {
    const openai = candidates.find((model) => /(gpt|chatgpt|o[134])/iu.test(model));
    if (openai) {
      return candidates.find((model) => /(gpt|chatgpt|o[134])/iu.test(model) && CHEAP_MODEL_PATTERN.test(model))
        ?? openai;
    }
  }
  const cheap = candidates.find((model) => CHEAP_MODEL_PATTERN.test(model));
  return cheap ?? candidates[0] ?? null;
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function readResponseError(text: string): string {
  const payload = parseJson(text);
  if (isRecord(payload)) {
    const error = payload.error;
    if (isRecord(error) && typeof error.message === 'string') {
      return truncate(error.message, MAX_ERROR_LENGTH);
    }
    if (typeof error === 'string') return truncate(error, MAX_ERROR_LENGTH);
    if (typeof payload.message === 'string') return truncate(payload.message, MAX_ERROR_LENGTH);
    if (typeof payload.detail === 'string') return truncate(payload.detail, MAX_ERROR_LENGTH);
  }
  const plain = text.trim();
  if (!plain) return 'REQUEST_FAILED';
  return truncate(plain, MAX_ERROR_LENGTH);
}

function looksLikeHtml(text: string): boolean {
  const trimmed = text.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html');
}

function truncate(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1)}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}