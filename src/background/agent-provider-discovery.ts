import {
  AGENT_API_KEY_EMPTY,
  AGENT_DATA_DISCLOSURE_REQUIRED,
  AGENT_HOST_PERMISSION_DENIED,
  AGENT_PERSONAL_COMMUNICATIONS_PERMISSION_REQUIRED,
} from '@/api/errors';
import { authStore } from '@/auth/auth-store';
import { hasAgentPersonalCommunicationsPermission } from '@/auth/agent-data-permission';
import { resolveAgentProviderEndpoint } from '@/agent-harness/models';
import {
  detectAgentProviderProtocols,
  discoverAgentProviderModels,
  testAgentProviderModels,
  type AgentModelDiscoveryResult,
  type AgentModelTestResult,
  type AgentProtocolDetectionResult,
} from '@/agent-harness/provider-discovery';
import { hasAgentProviderHostPermission } from '@/agent-harness/provider-access';
import { isDisclosureAcceptedFor } from '@/bgsm-agent/disclosure';
import type { AgentCustomProviderProtocol } from '@/types';

export type AgentProtocolDetectionRequest = {
  baseUrl: string;
  apiKey?: string;
  model?: string;
};

export type AgentModelDiscoveryRequest = {
  baseUrl: string;
  protocol: AgentCustomProviderProtocol;
  apiKey?: string;
  model?: string;
};

export type AgentModelTestRequest = {
  baseUrl: string;
  protocol: AgentCustomProviderProtocol;
  apiKey?: string;
  models: string[];
};

export async function detectCustomAgentProviderProtocols(
  input: AgentProtocolDetectionRequest,
): Promise<AgentProtocolDetectionResult> {
  const context = await resolveCustomDiscoveryContext(input);
  return await detectAgentProviderProtocols({
    baseUrl: input.baseUrl,
    apiKey: context.apiKey,
    model: input.model,
  });
}

export async function discoverCustomAgentProviderModels(
  input: AgentModelDiscoveryRequest,
): Promise<AgentModelDiscoveryResult> {
  const context = await resolveCustomDiscoveryContext(input);
  return await discoverAgentProviderModels({
    baseUrl: input.baseUrl,
    protocol: input.protocol,
    apiKey: context.apiKey,
  });
}

export async function testCustomAgentProviderModels(
  input: AgentModelTestRequest,
): Promise<{ results: readonly AgentModelTestResult[] }> {
  const context = await resolveCustomDiscoveryContext(input);
  return {
    results: await testAgentProviderModels({
      baseUrl: input.baseUrl,
      protocol: input.protocol,
      apiKey: context.apiKey,
      models: input.models,
    }),
  };
}

async function resolveCustomDiscoveryContext(input: {
  baseUrl: string;
  protocol?: AgentCustomProviderProtocol;
  model?: string;
  apiKey?: string;
}): Promise<{ apiKey: string }> {
  // Validate the URL and host permission against the exact origin the browser will contact.
  const endpoint = resolveAgentProviderEndpoint(
    'custom-openai-compatible',
    input.baseUrl,
    input.protocol ?? 'chat-completions',
  );
  const config = await authStore.getConfig();
  if (!isDisclosureAcceptedFor(
    config.agentDataDisclosureAcceptance,
    endpoint.provider,
    endpoint.canonicalOrigin,
  )) {
    throw new Error(AGENT_DATA_DISCLOSURE_REQUIRED);
  }
  if (!await hasAgentPersonalCommunicationsPermission()) {
    throw new Error(AGENT_PERSONAL_COMMUNICATIONS_PERMISSION_REQUIRED);
  }
  if (!await hasAgentProviderHostPermission(
    endpoint.provider,
    endpoint.canonicalBaseUrl,
  )) {
    throw new Error(AGENT_HOST_PERMISSION_DENIED);
  }
  const typedApiKey = input.apiKey?.trim();
  if (typedApiKey) return { apiKey: typedApiKey };
  const snapshot = await authStore.getAgentProviderCredentialSnapshot({
    provider: 'custom-openai-compatible',
    protocol: input.protocol ?? config.agentProvider.protocol ?? 'chat-completions',
    baseUrl: input.baseUrl,
    model: input.model?.trim() || config.agentProvider.model,
  });
  if (!snapshot?.apiKey) throw new Error(AGENT_API_KEY_EMPTY);
  return { apiKey: snapshot.apiKey };
}