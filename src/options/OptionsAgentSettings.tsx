import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  CircleAlert,
  CircleCheck,
  CircleX,
  Eye,
  EyeOff,
  Link2,
  Play,
  Sparkles,
} from "lucide-react";
import { authStore } from "@/auth/auth-store";
import {
  hasAgentPersonalCommunicationsPermission,
  requestAgentPersonalCommunicationsPermission,
} from "@/auth/agent-data-permission";
import { BackgroundCallError, bgCall } from "@/utils/messaging";
import {
  AGENT_PERSONAL_COMMUNICATIONS_PERMISSION_REQUIRED,
  translateError,
} from "@/api/errors";
import { Button } from "@/ui/shadcn/button";
import { Spinner } from "@/ui/shadcn/spinner";
import { Input } from "@/ui/shadcn/input";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n";
import {
  getProvider as getAgentProvider,
  type AgentProviderEndpoint,
  isSavedAgentCredentialEligible,
  resolveAgentModelContextCapability,
  resolveAgentProviderEndpoint,
  trustedAgentModelContextCapability,
} from "@/agent-harness/models";
import type {
  AgentProtocolDetectionResult,
  AgentProtocolProbeResult,
} from "@/agent-harness/provider-discovery";
import {
  getAgentProviderHostAccess,
  hasAgentProviderHostPermission,
  requestAgentProviderHostPermission,
} from "@/agent-harness/provider-access";
import { isDisclosureAcceptedFor } from "@/bgsm-agent/disclosure";
import type {
  AgentCustomProviderProtocol,
  AgentProviderConfig,
  AgentProviderId,
} from "@/types";
import type {
  AgentStorageUsageSnapshot,
} from "@/storage/agent-storage-store";
import { AgentDataDisclosurePanel } from "./AgentDataDisclosurePanel";
import {
  AgentStoragePanel,
  formatStorageBytes,
} from "./AgentStoragePanel";

const AGENT_PROVIDER_ID: AgentProviderId = "custom-openai-compatible";
const customAgentProvider = getAgentProvider(AGENT_PROVIDER_ID);
const DEFAULT_CUSTOM_AGENT_PROTOCOL: AgentCustomProviderProtocol = "chat-completions";
function customAgentConfigOf(config: AgentProviderConfig): AgentProviderConfig | null {
  return config.provider === AGENT_PROVIDER_ID ? config : null;
}
const MIN_AGENT_CONTEXT_WINDOW = 4_096;
const MAX_AGENT_CONTEXT_WINDOW = 2_000_000;

type ModelTestState = {
  status: "testing" | "ok" | "error";
  latencyMs: number | null;
  httpStatus: number | null;
  error: string | null;
};

export type OptionsAgentSettingsSnapshot = Readonly<{
  providerConfig: AgentProviderConfig;
}>;

export const DEFAULT_OPTIONS_AGENT_SETTINGS_SNAPSHOT: OptionsAgentSettingsSnapshot = {
  providerConfig: {
    provider: "openai",
    protocol: null,
    baseUrl: null,
    model: getAgentProvider("openai").defaultModel,
    declaredContextWindow: null,
    workingContextWindow: null,
    apiKeyEncrypted: null,
    apiKeyCryptoMeta: null,
    credentialScope: null,
    credentialRevision: null,
    capability: null,
  },
};


type AgentMessage = { kind: "ok" | "warn" | "err"; text: string };

type OptionsAgentSettingsProps = {
  snapshot: OptionsAgentSettingsSnapshot;
  onRefresh: () => Promise<void>;
};

export function OptionsAgentSettings({
  snapshot,
  onRefresh,
}: OptionsAgentSettingsProps) {
  const initial = snapshot.providerConfig;
  const initialCustom = customAgentConfigOf(initial);
  const agentProvider = AGENT_PROVIDER_ID;
  const [agentProtocol, setAgentProtocol] = useState<AgentCustomProviderProtocol>(
    initialCustom?.protocol ?? DEFAULT_CUSTOM_AGENT_PROTOCOL,
  );
  const [agentBaseUrl, setAgentBaseUrl] = useState(initialCustom?.baseUrl ?? "");
  const [agentModel, setAgentModel] = useState(
    initialCustom?.model ?? customAgentProvider.defaultModel,
  );
  const [agentDeclaredContextWindow, setAgentDeclaredContextWindow] = useState(
    initialCustom?.declaredContextWindow == null
      ? ""
      : String(initialCustom.declaredContextWindow),
  );
  const [agentWorkingContextWindow, setAgentWorkingContextWindow] = useState(
    initialCustom?.workingContextWindow == null
      ? ""
      : String(initialCustom.workingContextWindow),
  );
  const [agentApiKey, setAgentApiKey] = useState("");
  const [showAgentApiKey, setShowAgentApiKey] = useState(false);
  const [savedAgentProviderConfig, setSavedAgentProviderConfig] =
    useState<AgentProviderConfig>(initial);
  const [agentHostAccessGranted, setAgentHostAccessGranted] = useState(false);
  const [agentHostAccessBusy, setAgentHostAccessBusy] = useState(false);
  const [agentDisclosureAccepted, setAgentDisclosureAccepted] = useState(false);
  const [agentDisclosureBusy, setAgentDisclosureBusy] = useState(false);
  const agentDisclosureTargetRef = useRef<AgentProviderEndpoint | null>(null);
  const [agentSaveBusy, setAgentSaveBusy] = useState(false);
  const [agentTestBusy, setAgentTestBusy] = useState(false);
  const [protocolSelectionMode, setProtocolSelectionMode] = useState<"auto" | "manual">("manual");
  const [protocolBusy, setProtocolBusy] = useState(false);
  const [protocolResult, setProtocolResult] = useState<AgentProtocolDetectionResult | null>(null);
  const [protocolDetectError, setProtocolDetectError] = useState<string | null>(null);
  const [modelDiscoveryBusy, setModelDiscoveryBusy] = useState(false);
  const [modelDiscoveryError, setModelDiscoveryError] = useState<string | null>(null);
  const [modelCandidates, setModelCandidates] = useState<string[]>([]);
  const [modelTestBusy, setModelTestBusy] = useState(false);
  const [modelTestResults, setModelTestResults] = useState<Record<string, ModelTestState>>({});
  const [agentStorageUsage, setAgentStorageUsage] =
    useState<AgentStorageUsageSnapshot | null>(null);
  const [agentStorageLoading, setAgentStorageLoading] = useState(true);
  const [agentStorageClearBusy, setAgentStorageClearBusy] = useState(false);
  const [agentStorageError, setAgentStorageError] = useState<string | null>(null);
  const [agentStorageNotice, setAgentStorageNotice] = useState<string | null>(null);
  const [agentMsg, setAgentMsg] = useState<AgentMessage | null>(null);
  const { locale, m } = useI18n();

  useEffect(() => {
    const providerConfig = snapshot.providerConfig;
    const customConfig = customAgentConfigOf(providerConfig);
    setAgentProtocol(customConfig?.protocol ?? DEFAULT_CUSTOM_AGENT_PROTOCOL);
    setAgentBaseUrl(customConfig?.baseUrl ?? "");
    setAgentModel(customConfig?.model ?? customAgentProvider.defaultModel);
    setAgentDeclaredContextWindow(
      customConfig?.declaredContextWindow == null
        ? ""
        : String(customConfig.declaredContextWindow),
    );
    setAgentWorkingContextWindow(
      customConfig?.workingContextWindow == null
        ? ""
        : String(customConfig.workingContextWindow),
    );
    setSavedAgentProviderConfig(providerConfig);
    setProtocolSelectionMode("manual");
    setProtocolResult(null);
    setProtocolDetectError(null);
    setModelDiscoveryError(null);
    setModelCandidates([]);
    setModelTestResults({});
  }, [snapshot]);

  const loadAgentStorageUsage = async () => {
    setAgentStorageLoading(true);
    setAgentStorageError(null);
    try {
      const usage = await bgCall("getAgentStorageUsage");
      setAgentStorageUsage(usage);
    } catch (error) {
      const message = error instanceof BackgroundCallError
        ? error.message
        : translateError(error, m);
      setAgentStorageError(m.options.agentStorageUnavailable(message));
    } finally {
      setAgentStorageLoading(false);
    }
  };

  useEffect(() => {
    void loadAgentStorageUsage();
  }, []);

  const selectedLabel = m.options.agentProviderCustomLabel;
  const trustedAgentContextCapability = trustedAgentModelContextCapability(
    agentProvider,
    agentModel,
  );
  const agentDeclaredContextRequired = !trustedAgentContextCapability;
  const parsedDeclaredContextWindow = parseAgentContextWindow(agentDeclaredContextWindow);
  const parsedWorkingContextWindow = parseAgentContextWindow(agentWorkingContextWindow);
  const agentDeclaredContextValid =
    parsedDeclaredContextWindow !== undefined &&
    (!agentDeclaredContextRequired || parsedDeclaredContextWindow !== null);
  const resolvedDeclaredContextWindow = parsedDeclaredContextWindow ?? null;
  const selectedProviderContextWindow = resolveAgentModelContextCapability({
    provider: agentProvider,
    model: agentModel,
    declaredContextWindow: resolvedDeclaredContextWindow,
  })?.contextWindow;
  const agentWorkingContextExceedsProvider = parsedWorkingContextWindow != null &&
    selectedProviderContextWindow != null &&
    parsedWorkingContextWindow > selectedProviderContextWindow;
  const agentWorkingContextValid = parsedWorkingContextWindow !== undefined &&
    !agentWorkingContextExceedsProvider;
  const agentContextSettingsValid = agentDeclaredContextValid && agentWorkingContextValid;
  const agentBaseUrlReady = !!agentBaseUrl.trim();
  const canRemoveSavedAgentApiKey = !!savedAgentProviderConfig.apiKeyEncrypted &&
    savedAgentProviderConfig.provider === agentProvider &&
    agentBaseUrl === (savedAgentProviderConfig.baseUrl ?? "");
  const hasEligibleSavedAgentApiKey = isSavedAgentCredentialEligible(
    savedAgentProviderConfig,
    {
      provider: agentProvider,
      baseUrl: agentBaseUrl,
    },
  );
  const agentDisclosureTarget = resolveDisclosureTarget(
    agentProvider,
    agentBaseUrl,
    agentProtocol,
  );
  useLayoutEffect(() => {
    agentDisclosureTargetRef.current = agentDisclosureTarget;
  }, [agentDisclosureTarget]);
  const customAgentHostAccessRequired = !!agentDisclosureTarget &&
    getAgentProviderHostAccess(
      agentDisclosureTarget.provider,
      agentDisclosureTarget.canonicalBaseUrl,
    ).kind === "optional";
  const canTestAgentConnection =
    !!(agentApiKey.trim() || hasEligibleSavedAgentApiKey) &&
    agentBaseUrlReady &&
    agentContextSettingsValid &&
    agentDisclosureAccepted &&
    agentHostAccessGranted;
  const canDiscoverAgent =
    agentBaseUrlReady &&
    !!(agentApiKey.trim() || hasEligibleSavedAgentApiKey) &&
    agentDisclosureAccepted &&
    agentHostAccessGranted;

  useEffect(() => {
    let current = true;
    if (!agentDisclosureTarget) {
      setAgentHostAccessGranted(false);
      setAgentDisclosureAccepted(false);
      return () => {
        current = false;
      };
    }
    const refreshPermissions = async () => {
      const [hostAccessGranted, config, dataCollectionPermissionGranted] = await Promise.all([
        hasAgentProviderHostPermission(
          agentDisclosureTarget.provider,
          agentDisclosureTarget.canonicalBaseUrl,
        ),
        authStore.getConfig(),
        hasAgentPersonalCommunicationsPermission(),
      ]);
      if (!current) return;
      setAgentHostAccessGranted(hostAccessGranted);
      setAgentDisclosureAccepted(
        dataCollectionPermissionGranted && isDisclosureAcceptedFor(
          config.agentDataDisclosureAcceptance,
          agentDisclosureTarget.provider,
          agentDisclosureTarget.canonicalOrigin,
        ),
      );
    };
    const handlePermissionChange = () => {
      void refreshPermissions();
    };
    const permissionAddedEvent = chrome.permissions.onAdded as chrome.permissions.PermissionsAddedEvent & {
      removeListener?: (listener: typeof handlePermissionChange) => void;
    };
    const permissionRemovedEvent = chrome.permissions.onRemoved as chrome.permissions.PermissionsRemovedEvent & {
      removeListener?: (listener: typeof handlePermissionChange) => void;
    };
    void refreshPermissions();
    permissionAddedEvent.addListener(handlePermissionChange);
    permissionRemovedEvent.addListener(handlePermissionChange);
    return () => {
      current = false;
      permissionAddedEvent.removeListener?.(handlePermissionChange);
      permissionRemovedEvent.removeListener?.(handlePermissionChange);
    };
  }, [agentDisclosureTarget?.canonicalOrigin, agentDisclosureTarget?.provider]);

  const requestAgentConnectionTest = (apiKey?: string) => bgCall(
    "testAgentProviderConnection",
    {
      provider: agentProvider,
      protocol: agentProtocol,
      baseUrl: agentBaseUrl,
      model: agentModel,
      declaredContextWindow: resolvedDeclaredContextWindow,
      workingContextWindow: parsedWorkingContextWindow,
      apiKey,
    },
  );

  const formatAgentConnectionError = (error: unknown) => (
    error instanceof BackgroundCallError ? error.message : translateError(error, m)
  );

  const formatProbeDiagnostic = (probe: AgentProtocolProbeResult) => {
    if (probe.status === "ok") return `${probe.latencyMs} ms`;
    if (probe.status === "auth" && probe.httpStatus != null) {
      return m.options.agentProtocolAuthFailed(probe.httpStatus);
    }
    if (probe.httpStatus != null) {
      return m.options.agentProtocolHttpError(probe.httpStatus);
    }
    if (probe.error === "REQUEST_TIMEOUT") return m.options.agentProtocolTimeout;
    if (probe.error === "NETWORK_ERROR") return m.options.agentProtocolNetworkError;
    return probe.error ?? m.options.agentProtocolNetworkError;
  };

  const formatDiscoveryDiagnostic = (httpStatus: number | null, error: string | null) => {
    if (error === "REQUEST_TIMEOUT") return m.options.agentProtocolTimeout;
    if (error === "NETWORK_ERROR") return m.options.agentProtocolNetworkError;
    if ((httpStatus === 401 || httpStatus === 403) && httpStatus != null) {
      return m.options.agentProtocolAuthFailed(httpStatus);
    }
    if (httpStatus != null) return m.options.agentProtocolHttpError(httpStatus);
    return error ?? m.options.agentProtocolNetworkError;
  };

  const protocolName = (protocol: AgentCustomProviderProtocol) => {
    if (protocol === "responses") return m.options.agentProtocolResponses;
    if (protocol === "anthropic-messages") return m.options.agentProtocolAnthropic;
    return m.options.agentProtocolChat;
  };

  const selectModel = (model: string) => {
    setAgentMsg(null);
    setModelDiscoveryError(null);
    setAgentModel(model);
  };

  const markTesting = (models: string[]) => {
    setModelTestResults((current) => {
      const next = { ...current };
      for (const model of models) {
        next[model] = {
          status: "testing",
          latencyMs: null,
          httpStatus: null,
          error: null,
        };
      }
      return next;
    });
  };

  const clearModelTestStatuses = () => {
    setModelTestResults({});
  };

  const runProtocolDetection = async () => {
    if (!agentBaseUrl.trim()) return;
    const typedModel = agentModel.trim();
    const modelForDetection =
      typedModel && typedModel !== customAgentProvider.defaultModel
        ? typedModel
        : undefined;
    setProtocolBusy(true);
    setProtocolDetectError(null);
    setAgentMsg(null);
    try {
      const result = await bgCall("detectAgentProviderProtocols", {
        baseUrl: agentBaseUrl.trim(),
        apiKey: agentApiKey.trim() || undefined,
        model: modelForDetection,
      });
      setProtocolResult(result);
      setModelCandidates(result.models);
      if (!result.recommendedProtocol) {
        setProtocolSelectionMode("auto");
        clearModelTestStatuses();
        return;
      }
      setProtocolSelectionMode("auto");
      setAgentProtocol(result.recommendedProtocol);
      if (result.normalizedBaseUrl) setAgentBaseUrl(result.normalizedBaseUrl);
      const adoptedModel = result.probeModel;
      if (
        adoptedModel &&
        (!agentModel.trim() || agentModel === customAgentProvider.defaultModel)
      ) {
        setAgentModel(adoptedModel);
      }
      const recommendedProbe = result.probes.find(
        (probe) => probe.protocol === result.recommendedProtocol,
      );
      if (adoptedModel && recommendedProbe?.status === "ok") {
        setModelTestResults({
          [adoptedModel]: {
            status: "ok",
            latencyMs: recommendedProbe.latencyMs,
            httpStatus: recommendedProbe.httpStatus,
            error: null,
          },
        });
      } else {
        clearModelTestStatuses();
      }
    } catch (error) {
      setProtocolDetectError(formatAgentConnectionError(error));
    } finally {
      const permissionTarget = agentDisclosureTarget;
      if (permissionTarget) {
        const granted = await hasAgentProviderHostPermission(
          permissionTarget.provider,
          permissionTarget.canonicalBaseUrl,
        );
        setAgentHostAccessGranted(granted);
      }
      setProtocolBusy(false);
    }
  };

  const runModelDetection = async () => {
    if (!agentBaseUrl.trim()) return;
    setModelDiscoveryBusy(true);
    setModelDiscoveryError(null);
    setAgentMsg(null);
    try {
      const result = await bgCall("discoverAgentProviderModels", {
        baseUrl: agentBaseUrl.trim(),
        protocol: agentProtocol,
        apiKey: agentApiKey.trim() || undefined,
        model: agentModel.trim() || undefined,
      });
      if (result.normalizedBaseUrl) setAgentBaseUrl(result.normalizedBaseUrl);
      if (result.models.length === 0) {
        setModelCandidates([]);
        setModelTestResults({});
        setModelDiscoveryError(
          result.error === "EMPTY_MODEL_LIST"
            ? m.options.agentModelDetectedEmpty
            : formatDiscoveryDiagnostic(result.httpStatus, result.error),
        );
        return;
      }
      setModelCandidates(result.models);
      clearModelTestStatuses();
      if (!agentModel.trim() || agentModel === customAgentProvider.defaultModel) {
        setAgentModel(result.models[0]!);
      }
    } catch (error) {
      setModelDiscoveryError(formatAgentConnectionError(error));
    } finally {
      setModelDiscoveryBusy(false);
    }
  };

  const runModelTests = async (onlyModels?: string[]) => {
    if (!agentBaseUrl.trim()) return;
    const targets = (onlyModels?.length
      ? onlyModels
      : modelCandidates.length > 0
        ? modelCandidates
        : agentModel.trim()
          ? [agentModel.trim()]
          : []
    ).filter(Boolean);
    if (targets.length === 0) return;
    setModelTestBusy(true);
    setAgentMsg(null);
    markTesting(targets);
    try {
      const { results } = await bgCall("testAgentProviderModels", {
        baseUrl: agentBaseUrl.trim(),
        protocol: agentProtocol,
        apiKey: agentApiKey.trim() || undefined,
        models: targets,
      });
      setModelTestResults((current) => {
        const next = { ...current };
        for (const result of results) {
          next[result.model] = {
            status: result.ok ? "ok" : "error",
            latencyMs: result.latencyMs,
            httpStatus: result.httpStatus,
            error: result.error,
          };
        }
        return next;
      });
      const available = results.filter((result) => result.ok).length;
      setAgentMsg({
        kind: available > 0 ? "ok" : "warn",
        text: m.options.agentModelTestSummary(available, results.length),
      });
    } catch (error) {
      setModelTestResults((current) => {
        const next = { ...current };
        for (const model of targets) delete next[model];
        return next;
      });
      setModelDiscoveryError(formatAgentConnectionError(error));
    } finally {
      setModelTestBusy(false);
    }
  };

  const saveAgentSettings = async () => {
    setAgentSaveBusy(true);
    setAgentMsg(null);
    try {
      await authStore.updateAgentProviderConfig({
        provider: agentProvider,
        protocol: agentProtocol,
        baseUrl: agentBaseUrl,
        model: agentModel,
        declaredContextWindow: resolvedDeclaredContextWindow,
        workingContextWindow: parsedWorkingContextWindow,
        apiKey: agentApiKey,
      });
      setAgentApiKey("");
      await onRefresh();
      const target = agentDisclosureTarget;
      const hasHostAccess = !!target && await hasAgentProviderHostPermission(
        target.provider,
        target.canonicalBaseUrl,
      );
      setAgentHostAccessGranted(hasHostAccess);
      if (!hasHostAccess) {
        setAgentMsg({ kind: "ok", text: m.options.agentSavedNeedsHostAccess });
        return;
      }
      try {
        const result = await requestAgentConnectionTest();
        await onRefresh();
        setAgentMsg({
          kind: "ok",
          text: m.options.agentSavedAndTested(
            selectedLabel,
            result.model,
            result.latencyMs,
          ),
        });
      } catch (error) {
        setAgentMsg({
          kind: "err",
          text: m.options.agentSavedTestFailed(formatAgentConnectionError(error)),
        });
      }
    } catch (error) {
      setAgentMsg({ kind: "err", text: formatAgentConnectionError(error) });
    } finally {
      setAgentSaveBusy(false);
    }
  };

  const clearAgentApiKey = async () => {
    setAgentMsg(null);
    try {
      await authStore.clearAgentProviderApiKey();
      setAgentApiKey("");
      await onRefresh();
      setAgentMsg({ kind: "ok", text: m.options.agentKeyRemoved });
    } catch (error) {
      setAgentMsg({ kind: "err", text: translateError(error, m) });
    }
  };

  const clearAgentToolCache = async () => {
    setAgentStorageClearBusy(true);
    setAgentStorageError(null);
    setAgentStorageNotice(null);
    try {
      const result = await bgCall("clearAgentToolCache");
      setAgentStorageUsage(result.usage);
      setAgentStorageNotice(m.options.agentStorageCacheCleared(
        result.deletedArtifacts,
        formatStorageBytes(result.freedBytes, locale),
        result.protectedArtifacts,
      ));
    } catch (error) {
      const message = error instanceof BackgroundCallError
        ? error.message
        : translateError(error, m);
      setAgentStorageError(m.options.agentStorageClearFailed(message));
    } finally {
      setAgentStorageClearBusy(false);
    }
  };

  const testAgentConnection = async () => {
    const permissionTarget = agentDisclosureTarget;
    setAgentTestBusy(true);
    setAgentMsg(null);
    try {
      const result = await requestAgentConnectionTest(agentApiKey.trim() || undefined);
      setAgentMsg({
        kind: "ok",
        text: m.options.agentTestOk(
          selectedLabel,
          result.model,
          result.latencyMs,
        ),
      });
    } catch (error) {
      setAgentMsg({ kind: "err", text: formatAgentConnectionError(error) });
    } finally {
      if (permissionTarget) {
        const granted = await hasAgentProviderHostPermission(
          permissionTarget.provider,
          permissionTarget.canonicalBaseUrl,
        );
        setAgentHostAccessGranted(granted);
      }
      setAgentTestBusy(false);
    }
  };

  const acceptAgentDisclosure = async () => {
    if (!agentDisclosureTarget) return;
    const target = agentDisclosureTarget;
    setAgentDisclosureBusy(true);
    setAgentMsg(null);
    try {
      const permission = await requestAgentPersonalCommunicationsPermission();
      if (permission === "denied") {
        throw new Error(AGENT_PERSONAL_COMMUNICATIONS_PERMISSION_REQUIRED);
      }
      const currentTarget = agentDisclosureTargetRef.current;
      if (
        !currentTarget ||
        currentTarget.provider !== target.provider ||
        currentTarget.canonicalOrigin !== target.canonicalOrigin
      ) return;
      await authStore.acceptAgentDataDisclosure({
        provider: target.provider,
        protocol: target.profile.protocol as AgentCustomProviderProtocol,
        baseUrl: target.canonicalBaseUrl,
      });
      const acceptedTarget = agentDisclosureTargetRef.current;
      setAgentDisclosureAccepted(
        acceptedTarget?.provider === target.provider &&
        acceptedTarget?.canonicalOrigin === target.canonicalOrigin,
      );
    } catch (error) {
      setAgentDisclosureAccepted(false);
      setAgentMsg({ kind: "err", text: translateError(error, m) });
    } finally {
      setAgentDisclosureBusy(false);
    }
  };

  const grantAgentHostAccess = async () => {
    if (!agentDisclosureTarget) return;
    setAgentHostAccessBusy(true);
    setAgentMsg(null);
    try {
      await requestAgentProviderHostPermission(
        agentDisclosureTarget.provider,
        agentDisclosureTarget.canonicalBaseUrl,
      );
      setAgentHostAccessGranted(true);
    } catch (error) {
      setAgentHostAccessGranted(false);
      setAgentMsg({ kind: "err", text: translateError(error, m) });
    } finally {
      setAgentHostAccessBusy(false);
    }
  };

  const protocolOptions: ReadonlyArray<readonly [AgentCustomProviderProtocol, string]> = [
    ["chat-completions", m.options.agentProtocolChat],
    ["responses", m.options.agentProtocolResponses],
    ["anthropic-messages", m.options.agentProtocolAnthropic],
  ];
  const modelTestEntries = Object.values(modelTestResults);
  const testedModelCount = modelTestEntries.filter((entry) => entry.status !== "testing").length;
  const availableModelCount = modelTestEntries.filter((entry) => entry.status === "ok").length;
  const savedKeyBadgeVisible = hasEligibleSavedAgentApiKey && !agentApiKey.trim();

  return (
    <section>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-medium">{m.options.agentHeading}</h2>
          <p className="gsm-body-note mt-1">{m.options.agentIntro}</p>
        </div>
      </div>
      <div className="mt-3 grid gap-4 rounded-lg border border-border bg-muted/20 p-4">
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="agent-base-url"
              className="text-sm font-medium text-foreground"
            >
              {m.options.agentBaseUrlLabel}
            </label>
              <div
                className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-background p-1"
                role="group"
                aria-labelledby="agent-protocol-label"
              >
                <span id="agent-protocol-label" className="sr-only">
                  {m.options.agentProtocolLabel}
                </span>
                <button
                  type="button"
                  aria-pressed={protocolSelectionMode === "auto"}
                  onClick={() => void runProtocolDetection()}
                  disabled={
                    protocolBusy ||
                    agentSaveBusy ||
                    agentTestBusy ||
                    agentDisclosureBusy ||
                    agentHostAccessBusy ||
                    !canDiscoverAgent
                  }
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded px-2.5 text-xs font-medium transition-colors",
                    {
                      "bg-primary text-primary-foreground shadow-sm":
                        protocolSelectionMode === "auto",
                      "text-muted-foreground hover:bg-muted hover:text-foreground":
                        protocolSelectionMode !== "auto",
                      "opacity-50": !canDiscoverAgent,
                    },
                  )}
                >
                  {protocolBusy ? (
                    <Spinner className="size-3" />
                  ) : (
                    <Sparkles className="size-3" aria-hidden="true" />
                  )}
                  {m.options.agentProtocolAuto}
                </button>
                {protocolOptions.map(([protocol, label]) => {
                  const selected = protocolSelectionMode === "manual" && agentProtocol === protocol;
                  return (
                    <button
                      key={protocol}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setAgentMsg(null);
                        setProtocolDetectError(null);
                        setProtocolResult(null);
                        setProtocolSelectionMode("manual");
                        setAgentProtocol(protocol);
                        clearModelTestStatuses();
                      }}
                      className={cn(
                        "inline-flex h-7 items-center gap-1 rounded px-2.5 text-xs font-medium transition-colors",
                        {
                          "bg-primary text-primary-foreground shadow-sm": selected,
                          "text-muted-foreground hover:bg-muted hover:text-foreground": !selected,
                        },
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="overflow-hidden rounded-md border border-border bg-background">
              <div className="flex items-center gap-2 px-3 py-1.5">
                <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="agent-base-url"
                  value={agentBaseUrl}
                  onChange={(event) => {
                    setAgentMsg(null);
                    setProtocolDetectError(null);
                    setProtocolResult(null);
                    setModelDiscoveryError(null);
                    setProtocolSelectionMode("manual");
                    setAgentBaseUrl(event.currentTarget.value);
                    setModelCandidates([]);
                    clearModelTestStatuses();
                  }}
                  placeholder={m.options.agentBaseUrlPlaceholder}
                  className="h-8 border-0 bg-transparent px-0 font-mono text-xs shadow-none focus-visible:ring-0"
                  aria-describedby="agent-base-url-hint"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void runProtocolDetection()}
                  disabled={
                    protocolBusy ||
                    agentSaveBusy ||
                    agentTestBusy ||
                    agentDisclosureBusy ||
                    agentHostAccessBusy ||
                    !canDiscoverAgent
                  }
                >
                  {protocolBusy ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Sparkles data-icon="inline-start" />
                  )}
                  {protocolBusy
                    ? m.options.agentProtocolDetecting
                    : protocolResult
                      ? m.options.agentProtocolRedetect
                      : m.options.agentProtocolDetect}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {m.options.agentProtocolDetectHint}
                </p>
              </div>

              {protocolDetectError && (
                <div
                  className="flex items-start gap-1.5 border-t border-border px-3 py-2 text-xs text-destructive"
                  role="alert"
                >
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>{protocolDetectError}</span>
                </div>
              )}

              {protocolResult && (
                <div className="divide-y divide-border border-t border-border">
                  {protocolResult.probes.map((probe) => {
                    const adopted = protocolResult.recommendedProtocol === probe.protocol;
                    const ok = probe.status === "ok";
                    return (
                      <div
                        key={probe.protocol}
                        className="flex items-center gap-2 px-3 py-2 text-xs"
                        data-testid={`agent-protocol-probe-${probe.protocol}`}
                      >
                        <span className="w-28 shrink-0 font-medium text-foreground">
                          {protocolName(probe.protocol)}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                          {probe.endpoint
                            ? new URL(probe.endpoint).pathname
                            : probe.error ?? "—"}
                        </span>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 tabular-nums",
                            {
                              "text-success": ok,
                              "text-destructive": probe.status === "error" || probe.status === "auth",
                              "text-muted-foreground": probe.status === "not_found",
                            },
                          )}
                          title={probe.error ?? undefined}
                        >
                          {ok ? (
                            <CircleCheck className="size-3.5" aria-hidden="true" />
                          ) : (
                            <CircleX className="size-3.5" aria-hidden="true" />
                          )}
                          {adopted
                            ? `${m.options.agentProtocolAdopted} · ${formatProbeDiagnostic(probe)}`
                            : formatProbeDiagnostic(probe)}
                        </span>
                      </div>
                    );
                  })}
                  {!protocolResult.recommendedProtocol && (
                    <p className="flex items-center gap-1.5 px-3 py-2 text-xs text-warning">
                      <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                      {m.options.agentProtocolNotFound}
                    </p>
                  )}
                </div>
              )}
            </div>
            <p className="gsm-body-note" id="agent-base-url-hint">
              {m.options.agentBaseUrlHint}
            </p>
          </div>

        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="agent-api-key"
              className="text-sm font-medium text-foreground"
            >
              {m.options.agentApiKeyLabel}
            </label>
          </div>
          <div className="relative">
            <Input
              id="agent-api-key"
              type={showAgentApiKey ? "text" : "password"}
              value={agentApiKey}
              onChange={(event) => {
                setAgentMsg(null);
                setAgentApiKey(event.currentTarget.value);
                setProtocolResult(null);
                setProtocolDetectError(null);
                setModelDiscoveryError(null);
                clearModelTestStatuses();
              }}
              placeholder={m.options.agentApiKeyPlaceholder}
              className={cn("font-mono", { "pr-36": savedKeyBadgeVisible, "pr-10": !savedKeyBadgeVisible })}
            />
            {savedKeyBadgeVisible && (
              <span className="pointer-events-none absolute right-10 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline">
                {m.options.agentSavedKeyBadge}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowAgentApiKey((visible) => !visible)}
              aria-label={showAgentApiKey ? m.options.agentApiKeyHide : m.options.agentApiKeyShow}
              aria-pressed={showAgentApiKey}
              className="absolute right-1 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {showAgentApiKey ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="gsm-body-note">{m.options.agentApiKeyHint}</p>
          {hasEligibleSavedAgentApiKey && !agentApiKey.trim() && (
            <p className="gsm-body-note">{m.options.agentSavedKeyHint}</p>
          )}
          {savedAgentProviderConfig.apiKeyEncrypted && savedAgentProviderConfig.provider !== agentProvider && (
            <p className="text-xs text-warning">
              {m.options.agentReplaceKeyHint(
                getAgentProvider(savedAgentProviderConfig.provider).label,
              )}
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="agent-model"
              className="text-sm font-medium text-foreground"
            >
              {m.options.agentModelLabel}
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void runModelDetection()}
                  disabled={
                    modelDiscoveryBusy ||
                    modelTestBusy ||
                    protocolBusy ||
                    agentSaveBusy ||
                    agentTestBusy ||
                    agentDisclosureBusy ||
                    agentHostAccessBusy ||
                    !canDiscoverAgent
                  }
                >
                  {modelDiscoveryBusy ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Sparkles data-icon="inline-start" />
                  )}
                  {modelDiscoveryBusy
                    ? m.options.agentModelDetecting
                    : modelCandidates.length > 0
                      ? m.options.agentModelRedetect
                      : m.options.agentModelDetect}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void runModelTests()}
                  disabled={
                    modelTestBusy ||
                    modelDiscoveryBusy ||
                    protocolBusy ||
                    agentSaveBusy ||
                    agentTestBusy ||
                    agentDisclosureBusy ||
                    agentHostAccessBusy ||
                    !canDiscoverAgent ||
                    (modelCandidates.length === 0 && !agentModel.trim())
                  }
                >
                  {modelTestBusy ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Play data-icon="inline-start" />
                  )}
                  {modelTestBusy
                    ? m.options.agentModelTestingCandidates
                    : m.options.agentModelTestCandidates}
                </Button>
              </div>
          </div>
          <p className="gsm-body-note">{m.options.agentModelHint}</p>
          <Input
            id="agent-model"
            value={agentModel}
            onChange={(event) => {
              setAgentMsg(null);
              setModelDiscoveryError(null);
              setAgentModel(event.currentTarget.value);
            }}
            placeholder={customAgentProvider.defaultModel}
            className="font-mono"
          />

          {modelDiscoveryError && (
            <p className="flex items-start gap-1.5 text-xs text-destructive" role="alert">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{modelDiscoveryError}</span>
            </p>
          )}

          {modelCandidates.length > 0 && (
            <div className="mt-1 overflow-hidden rounded-md border border-border bg-background">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                <span>
                  {m.options.agentModelDetectedSummary(modelCandidates.length)}
                  {testedModelCount > 0 && (
                    <> · {m.options.agentModelTestSummary(availableModelCount, testedModelCount)}</>
                  )}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="size-3" aria-hidden="true" />
                  {m.options.agentModelDetectHint}
                </span>
              </div>
              <div className="max-h-56 divide-y divide-border overflow-y-auto">
                {modelCandidates.map((model) => {
                  const selected = agentModel === model;
                  const test = modelTestResults[model];
                  const statusLabel = !test
                    ? m.options.agentModelCandidateUntested
                    : test.status === "testing"
                      ? m.options.agentModelCandidateTesting
                      : test.status === "ok"
                        ? `${m.options.agentModelCandidateAvailable}${
                            test.latencyMs != null ? ` · ${test.latencyMs} ms` : ""
                          }`
                        : `${m.options.agentModelCandidateFailed}${
                            test.httpStatus != null ? ` · ${test.httpStatus}` : ""
                          }`;
                  return (
                    <div
                      key={model}
                      className={cn("flex items-center gap-2 px-3 py-2 text-xs", {
                        "bg-muted/30": selected,
                      })}
                    >
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => selectModel(model)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className={cn(
                            "inline-flex size-4 shrink-0 items-center justify-center rounded border",
                            {
                              "border-primary bg-primary text-primary-foreground": selected,
                              "border-border bg-background": !selected,
                            },
                          )}
                          aria-hidden="true"
                        >
                          {selected && <Check className="size-3" />}
                        </span>
                        <span className="truncate font-mono text-[11.5px] text-foreground">
                          {model}
                        </span>
                      </button>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 tabular-nums",
                          {
                            "text-success": test?.status === "ok",
                            "text-destructive": test?.status === "error",
                            "text-muted-foreground": !test || test.status === "testing",
                          },
                        )}
                        title={test?.error ?? undefined}
                      >
                        {test?.status === "testing" ? (
                          <Spinner className="size-3" />
                        ) : test?.status === "ok" ? (
                          <CircleCheck className="size-3.5" aria-hidden="true" />
                        ) : test?.status === "error" ? (
                          <CircleX className="size-3.5" aria-hidden="true" />
                        ) : (
                          <span className="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                        )}
                        {statusLabel}
                      </span>
                      <button
                        type="button"
                        title={m.options.agentModelTestCurrent}
                        aria-label={`${m.options.agentModelTestCurrent}: ${model}`}
                        onClick={() => void runModelTests([model])}
                        disabled={
                          modelTestBusy ||
                          modelDiscoveryBusy ||
                          protocolBusy ||
                          !canDiscoverAgent
                        }
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        <Play className="size-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <p className="gsm-body-note">{m.options.agentModelDetectHint}</p>
        </div>

        <details
          className="border-t border-border pt-3"
          data-testid="agent-advanced-settings"
        >
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            {m.options.agentAdvancedSettings}
          </summary>
          <div className="mt-3 grid gap-4">
            <div className="grid gap-1.5">
              <label
                htmlFor="agent-provider-context-window"
                  className="text-sm font-medium text-foreground"
                >
                  {m.options.agentProviderContextWindowLabel}
                </label>
                <p className="gsm-body-note">
                  {m.options.agentProviderContextWindowHint}
                </p>
                <Input
                  id="agent-provider-context-window"
                  data-testid="agent-provider-context-window"
                  type="number"
                  inputMode="numeric"
                  min={MIN_AGENT_CONTEXT_WINDOW}
                  max={MAX_AGENT_CONTEXT_WINDOW}
                  step={1}
                  required={agentDeclaredContextRequired}
                  aria-invalid={!agentDeclaredContextValid}
                  value={agentDeclaredContextWindow}
                  onChange={(event) => {
                    setAgentMsg(null);
                    setAgentDeclaredContextWindow(event.currentTarget.value);
                  }}
                  placeholder={trustedAgentContextCapability
                    ? String(trustedAgentContextCapability.contextWindow)
                    : "128000"}
                />
                {!agentDeclaredContextValid && (
                  <p className="text-xs text-destructive" role="alert">
                    {agentDeclaredContextWindow.trim()
                      ? m.options.agentContextWindowRange
                      : m.options.agentProviderContextWindowRequired}
                  </p>
                )}
            </div>

            <div className="grid gap-1.5">
              <label
                htmlFor="agent-working-context-window"
                className="text-sm font-medium text-foreground"
              >
                {m.options.agentWorkingContextWindowLabel}
              </label>
              <p className="gsm-body-note">
                {m.options.agentWorkingContextWindowHint}
              </p>
              <Input
                id="agent-working-context-window"
                data-testid="agent-working-context-window"
                type="number"
                inputMode="numeric"
                min={MIN_AGENT_CONTEXT_WINDOW}
                max={MAX_AGENT_CONTEXT_WINDOW}
                step={1}
                aria-invalid={!agentWorkingContextValid}
                value={agentWorkingContextWindow}
                onChange={(event) => {
                  setAgentMsg(null);
                  setAgentWorkingContextWindow(event.currentTarget.value);
                }}
                placeholder={m.options.agentWorkingContextWindowPlaceholder}
              />
              {!agentWorkingContextValid && (
                <p className="text-xs text-destructive" role="alert">
                  {agentWorkingContextExceedsProvider
                    ? m.options.agentWorkingContextWindowTooLarge
                    : m.options.agentContextWindowRange}
                </p>
              )}
            </div>
          </div>
        </details>

        {agentDisclosureTarget && (
          <AgentDataDisclosurePanel
            providerLabel={selectedLabel}
            canonicalOrigin={agentDisclosureTarget.canonicalOrigin}
            disclosureAccepted={agentDisclosureAccepted}
            disclosureBusy={agentDisclosureBusy}
            customHostAccessRequired={customAgentHostAccessRequired}
            hostAccessGranted={agentHostAccessGranted}
            hostAccessBusy={
              agentHostAccessBusy || agentDisclosureBusy || agentSaveBusy || agentTestBusy
            }
            onAcceptDisclosure={() => void acceptAgentDisclosure()}
            onGrantAccess={() => void grantAgentHostAccess()}
          />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={saveAgentSettings}
            disabled={
              agentSaveBusy ||
              agentDisclosureBusy ||
              agentHostAccessBusy ||
              agentTestBusy ||
              !agentModel.trim() ||
              !agentBaseUrlReady ||
              !agentContextSettingsValid
            }
          >
            {agentSaveBusy ? (
              <>
                <Spinner data-icon="inline-start" />
                {m.options.agentSaving}
              </>
            ) : (
              m.options.agentSave
            )}
          </Button>
          <Button
            variant="outline"
            onClick={() => void testAgentConnection()}
            disabled={
              agentTestBusy ||
              agentDisclosureBusy ||
              agentSaveBusy ||
              agentHostAccessBusy ||
              !agentModel.trim() ||
              !canTestAgentConnection
            }
          >
            {agentTestBusy ? (
              <>
                <Spinner data-icon="inline-start" />
                {m.options.agentTesting}
              </>
            ) : (
              m.options.agentTest
            )}
          </Button>
          {canRemoveSavedAgentApiKey && (
            <Button variant="ghost" onClick={() => void clearAgentApiKey()}>
              {m.options.agentRemoveKey}
            </Button>
          )}
        </div>
        {agentMsg && <AgentStatusNotice message={agentMsg} />}
      </div>
      <AgentStoragePanel
        usage={agentStorageUsage}
        loading={agentStorageLoading}
        clearBusy={agentStorageClearBusy}
        error={agentStorageError}
        notice={agentStorageNotice}
        onRefresh={loadAgentStorageUsage}
        onClearToolCache={clearAgentToolCache}
      />
    </section>
  );
}

export function parseAgentContextWindow(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d+$/u.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_AGENT_CONTEXT_WINDOW ||
    parsed > MAX_AGENT_CONTEXT_WINDOW
  ) return undefined;
  return parsed;
}

export function resolveDisclosureTarget(
  provider: AgentProviderId,
  baseUrl: string | null,
  protocol: AgentCustomProviderProtocol | null,
) {
  try {
    return resolveAgentProviderEndpoint(provider, baseUrl, protocol);
  } catch {
    return null;
  }
}

function AgentStatusNotice({ message }: { message: AgentMessage }) {
  return (
    <div
      data-testid="agent-connection-status"
      role={message.kind === "err" ? "alert" : "status"}
      aria-live={message.kind === "err" ? "assertive" : "polite"}
      className={cn("gsm-status-note", {
        "text-success": message.kind === "ok",
        "text-warning": message.kind === "warn",
        "text-destructive": message.kind === "err",
      })}
    >
      {message.text}
    </div>
  );
}