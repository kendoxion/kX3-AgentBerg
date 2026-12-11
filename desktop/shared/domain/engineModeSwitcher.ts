import {
  type AppSettings,
  type CloudBackendSettings,
  type EngineMode,
  type ModelSelection,
  type ProviderProfile,
  DEFAULT_GATEWAY_URL,
  MANAGED_PROVIDER_ID,
  MANAGED_PROVIDER_NAME,
} from "../types/settings";

export const DEFAULT_GOD_MODE_MODEL = "kx3/auto";

export function normalizedGatewayUrl(cloud: CloudBackendSettings): string {
  const raw = cloud.autoBaseUrl ? DEFAULT_GATEWAY_URL : cloud.baseUrl;
  return raw.trim().replace(/\/+$/, "");
}

export function isCloudConnected(cloud: CloudBackendSettings): boolean {
  return normalizedGatewayUrl(cloud).length > 0 && cloud.accessToken.trim().length > 0;
}

export function effectiveEngineMode(cloud: CloudBackendSettings): EngineMode {
  return isCloudConnected(cloud) ? cloud.mode : "GRANDMASTER";
}

export function buildManagedCloudProvider(baseUrl: string, accessToken: string): ProviderProfile {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  return {
    id: MANAGED_PROVIDER_ID,
    name: MANAGED_PROVIDER_NAME,
    baseUrl: `${clean}/v1`,
    apiKey: accessToken,
    extraHeaders: [],
    format: "OPENAI",
    autoBaseUrl: clean.toLowerCase() === DEFAULT_GATEWAY_URL.toLowerCase(),
  };
}

export function preferredByokProvider(settings: AppSettings): ProviderProfile | null {
  const lastId = settings.cloud.lastGrandMasterProviderId;
  if (lastId && lastId !== MANAGED_PROVIDER_ID) {
    const found = settings.providers.find((p) => p.id === lastId);
    if (found) return found;
  }
  return settings.providers.find((p) => p.id !== MANAGED_PROVIDER_ID) ?? null;
}

export interface SwitchModeOutcome {
  ok: boolean;
  needsBackendSetup?: boolean;
  settings: AppSettings;
}

export function applyEngineModeSwitch(settings: AppSettings, target: EngineMode): SwitchModeOutcome {
  if (target === "GOD_MODE" || target === "HYBRID") {
    if (!isCloudConnected(settings.cloud)) {
      return { ok: false, needsBackendSetup: true, settings };
    }
    const activeByokId =
      settings.activeSelection?.providerId && settings.activeSelection.providerId !== MANAGED_PROVIDER_ID
        ? settings.activeSelection.providerId
        : settings.cloud.lastGrandMasterProviderId ?? preferredByokProvider(settings)?.id ?? null;

    const managed = buildManagedCloudProvider(normalizedGatewayUrl(settings.cloud), settings.cloud.accessToken);
    const providers = [
      ...settings.providers.filter((p) => p.id !== MANAGED_PROVIDER_ID),
      managed,
    ];

    const keepLocalSelection =
      target === "HYBRID" &&
      settings.activeSelection !== null &&
      providers.some((p) => p.id === settings.activeSelection!.providerId);

    const rememberedCloud = settings.rememberedModels[MANAGED_PROVIDER_ID];
    const nextSelection: ModelSelection = keepLocalSelection
      ? settings.activeSelection!
      : {
          providerId: MANAGED_PROVIDER_ID,
          modelId: rememberedCloud?.modelId ?? DEFAULT_GOD_MODE_MODEL,
          reasoningEffort: rememberedCloud?.reasoningEffort ?? null,
        };

    return {
      ok: true,
      settings: {
        ...settings,
        providers,
        activeSelection: nextSelection,
        cloud: {
          ...settings.cloud,
          mode: target,
          enabled: true,
          lastGrandMasterProviderId: activeByokId,
        },
      },
    };
  }

  // GRANDMASTER
  const byok = preferredByokProvider(settings);
  const remembered = byok ? settings.rememberedModels[byok.id] : undefined;
  const nextSelection: ModelSelection | null =
    byok && remembered
      ? { providerId: byok.id, modelId: remembered.modelId, reasoningEffort: remembered.reasoningEffort }
      : settings.activeSelection?.providerId === MANAGED_PROVIDER_ID
        ? byok
          ? { providerId: byok.id, modelId: "gpt-4.1-mini", reasoningEffort: null }
          : null
        : settings.activeSelection;

  return {
    ok: true,
    settings: {
      ...settings,
      activeSelection: nextSelection,
      cloud: {
        ...settings.cloud,
        mode: "GRANDMASTER",
        enabled: false,
      },
    },
  };
}

export interface HybridFallbackTarget {
  provider: ProviderProfile;
  modelId: string;
  reasoningEffort: ModelSelection["reasoningEffort"];
}

export function resolveHybridFallback(
  settings: AppSettings,
  failedProviderId: string,
): HybridFallbackTarget | null {
  if (effectiveEngineMode(settings.cloud) !== "HYBRID" || !settings.cloud.hybridAutoFallback) {
    return null;
  }
  if (failedProviderId === MANAGED_PROVIDER_ID) {
    const byok = preferredByokProvider(settings);
    if (!byok) return null;
    const remembered = settings.rememberedModels[byok.id];
    if (!remembered) return null;
    return { provider: byok, modelId: remembered.modelId, reasoningEffort: remembered.reasoningEffort };
  }
  const cloudProvider =
    settings.providers.find((p) => p.id === MANAGED_PROVIDER_ID) ??
    buildManagedCloudProvider(normalizedGatewayUrl(settings.cloud), settings.cloud.accessToken);
  const remembered = settings.rememberedModels[MANAGED_PROVIDER_ID];
  return {
    provider: cloudProvider,
    modelId: remembered?.modelId ?? DEFAULT_GOD_MODE_MODEL,
    reasoningEffort: remembered?.reasoningEffort ?? null,
  };
}
