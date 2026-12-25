import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Bookmark,
  ChevronDown,
  CircleDot,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  ListFilter,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { evaluateProfile } from "@/domain/profileProgress";
import type { GitHubRepoFeed, GitHubWorkItem } from "@/types";

/**
 * Full-area T3 Code Pull Requests view matching Screenshot 3 1:1.
 */
export function PullRequestsView() {
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const createNewThread = useAppStore((s) => s.createNewThread);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setMainView = useAppStore((s) => s.setMainView);
  const openInAppBrowser = useAppStore((s) => s.openInAppBrowser);
  const settings = useAppStore((s) => s.settings);

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"updated" | "number">("updated");
  const [stateFilter, setStateFilter] = useState<"all" | "open">("all");
  const [loading, setLoading] = useState(false);
  const [feeds, setFeeds] = useState<Array<{ projectName: string; feed: GitHubRepoFeed }>>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const targets = projects.length > 0 ? projects : [];
      const results = await Promise.all(
        targets.map(async (p) => ({
          projectName: p.name,
          feed: await tauriBridge.github.repoFeed(p.path).catch(() => ({
            repoSlug: null,
            pullRequests: [],
            issues: [],
            error: null,
          })),
        })),
      );
      setFeeds(results);
    } finally {
      setLoading(false);
    }
  }, [projects]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, activeProjectId]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{ projectName: string; repoSlug: string | null; item: GitHubWorkItem }> = [];
    for (const entry of feeds) {
      for (const pr of entry.feed.pullRequests) {
        if (stateFilter === "open" && pr.state.toLowerCase() !== "open") continue;
        if (q) {
          const hay = `${pr.title} #${pr.number} ${pr.author} ${pr.labels.map((l) => `label:${l}`).join(" ")} ${entry.projectName}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        list.push({ projectName: entry.projectName, repoSlug: entry.feed.repoSlug, item: pr });
      }
    }
    return list.sort((a, b) =>
      sortBy === "number"
        ? b.item.number - a.item.number
        : b.item.updatedAt.localeCompare(a.item.updatedAt),
    );
  }, [feeds, query, sortBy, stateFilter]);

  const openLink = (url: string) => {
    if (settings?.browser.openLinksIn === "app") {
      openInAppBrowser(url);
    } else {
      void tauriBridge.extras.openUrl(url);
    }
  };

  const workOnPr = async (item: GitHubWorkItem) => {
    await createNewThread();
    setMainView("chat");
    await sendMessage(
      `Review GitHub Pull Request #${item.number}: "${item.title}" (${item.htmlUrl}).\n\nContext:\n${item.bodyPreview || "(no description)"}`,
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Centered Toolbar matching Screenshot 3 */}
      <div className="mx-auto flex w-full max-w-[920px] flex-wrap items-center gap-2 px-6 pt-5 pb-3">
        <div className="relative flex min-w-[260px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pull requests, or label:bug"
            className="h-9 w-full rounded-xl border border-white/[0.11] bg-card pl-9 pr-3 text-[13px] text-foreground placeholder:text-muted-foreground/75 outline-none transition-colors focus:border-primary"
          />
        </div>

        <button
          type="button"
          onClick={() => setSortBy((s) => (s === "updated" ? "number" : "updated"))}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-card px-3 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
        >
          <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{sortBy === "updated" ? "Sort" : "Sort: #"}</span>
        </button>

        <button
          type="button"
          onClick={() => setStateFilter((s) => (s === "all" ? "open" : "all"))}
          className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] transition-colors ${
            stateFilter === "open"
              ? "border-primary/60 bg-primary/15 text-foreground"
              : "border-white/[0.09] bg-card text-foreground/90 hover:bg-white/[0.06]"
          }`}
        >
          <ListFilter className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{stateFilter === "open" ? "Open only" : "Filters"}</span>
        </button>

        <button
          type="button"
          onClick={() => setQuery("")}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-card px-3 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
        >
          <Bookmark className="h-3.5 w-3.5 text-muted-foreground" />
          <span>Views</span>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>

        <button
          type="button"
          onClick={() => setStateFilter("all")}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-card px-3 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
        >
          <GitPullRequest className="h-3.5 w-3.5 text-muted-foreground" />
          <span>All</span>
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAll()}
          title="Refresh pull requests"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-card text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Body or Exact Empty State matching Screenshot 3 */}
      {items.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-20 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl text-muted-foreground/65">
            <GitMerge className="h-8 w-8 stroke-[1.4]" />
          </div>
          <h2 className="text-[16px] font-semibold text-foreground">No pull requests</h2>
          <p className="mt-1.5 max-w-[260px] text-[12.5px] leading-relaxed text-muted-foreground">
            Pull requests from every project in this workspace appear here.
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.11] bg-card px-3 text-[12px] font-medium text-foreground/90 transition-colors hover:bg-white/[0.06]"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span>Check again</span>
          </button>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
          <div className="mx-auto max-w-[920px] space-y-2">
            {items.map(({ projectName, repoSlug, item }) => (
              <div
                key={`${repoSlug ?? projectName}-pr-${item.number}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-card px-4 py-3 transition-colors hover:border-white/[0.15]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <GitPullRequest className="h-4 w-4 shrink-0 text-emerald-400" />
                    <button
                      type="button"
                      onClick={() => openLink(item.htmlUrl)}
                      className="truncate text-left text-[13.5px] font-medium text-foreground hover:text-primary"
                    >
                      {item.title}
                    </button>
                    <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground">
                      #{item.number}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                    <span>{repoSlug ?? projectName}</span>
                    <span>·</span>
                    <span>by @{item.author}</span>
                    {item.headRef && (
                      <>
                        <span>·</span>
                        <span className="font-mono">{item.headRef}</span>
                      </>
                    )}
                    {item.labels.map((lb) => (
                      <span key={lb} className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10.5px] text-foreground/80">
                        {lb}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openLink(item.htmlUrl)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                    title="Open link"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void workOnPr(item)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Work in thread</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Full-area T3 Code Issues view matching Screenshot 4 1:1.
 */
export function IssuesView() {
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const createNewThread = useAppStore((s) => s.createNewThread);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setMainView = useAppStore((s) => s.setMainView);
  const openInAppBrowser = useAppStore((s) => s.openInAppBrowser);
  const settings = useAppStore((s) => s.settings);

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"updated" | "number">("updated");
  const [loading, setLoading] = useState(false);
  const [feeds, setFeeds] = useState<Array<{ projectName: string; feed: GitHubRepoFeed }>>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.all(
        projects.map(async (p) => ({
          projectName: p.name,
          feed: await tauriBridge.github.repoFeed(p.path).catch(() => ({
            repoSlug: null,
            pullRequests: [],
            issues: [],
            error: null,
          })),
        })),
      );
      setFeeds(results);
    } finally {
      setLoading(false);
    }
  }, [projects]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, activeProjectId]);

  const hasTrackers = feeds.some((f) => Boolean(f.feed.repoSlug));
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{ projectName: string; repoSlug: string | null; item: GitHubWorkItem }> = [];
    for (const entry of feeds) {
      for (const iss of entry.feed.issues) {
        if (q) {
          const hay = `${iss.title} #${iss.number} ${iss.author} ${iss.labels.join(" ")} ${entry.projectName}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        list.push({ projectName: entry.projectName, repoSlug: entry.feed.repoSlug, item: iss });
      }
    }
    return list.sort((a, b) =>
      sortBy === "number"
        ? b.item.number - a.item.number
        : b.item.updatedAt.localeCompare(a.item.updatedAt),
    );
  }, [feeds, query, sortBy]);

  const openLink = (url: string) => {
    if (settings?.browser.openLinksIn === "app") {
      openInAppBrowser(url);
    } else {
      void tauriBridge.extras.openUrl(url);
    }
  };

  const workOnIssue = async (item: GitHubWorkItem) => {
    await createNewThread();
    setMainView("chat");
    await sendMessage(
      `Investigate & resolve GitHub Issue #${item.number}: "${item.title}" (${item.htmlUrl}).\n\nDetails:\n${item.bodyPreview || "(no description)"}`,
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Centered Toolbar matching Screenshot 4 */}
      <div className="mx-auto flex w-full max-w-[920px] flex-wrap items-center gap-2 px-6 pt-5 pb-3">
        <div className="relative flex min-w-[260px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search issues"
            className="h-9 w-full rounded-xl border border-white/[0.11] bg-card pl-9 pr-3 text-[13px] text-foreground placeholder:text-muted-foreground/75 outline-none transition-colors focus:border-primary"
          />
        </div>

        <button
          type="button"
          onClick={() => setSortBy((s) => (s === "updated" ? "number" : "updated"))}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-card px-3 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
        >
          <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{sortBy === "updated" ? "Sort" : "Sort: #"}</span>
        </button>

        <button
          type="button"
          onClick={() => setQuery("")}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-card px-3 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
        >
          <ListFilter className="h-3.5 w-3.5 text-muted-foreground" />
          <span>Filters</span>
        </button>

        <button
          type="button"
          onClick={() => setQuery("")}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-card px-3 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
        >
          <Bookmark className="h-3.5 w-3.5 text-muted-foreground" />
          <span>Views</span>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAll()}
          title="Refresh issues"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-card text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Body or Exact Empty State matching Screenshot 4 */}
      {items.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-20 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-card text-muted-foreground">
            <CircleDot className="h-4 w-4" />
          </div>
          <h2 className="text-[16px] font-semibold text-foreground">
            {hasTrackers ? "No open issues" : "No trackers to read"}
          </h2>
          <p className="mt-1.5 max-w-[300px] text-[12.5px] leading-relaxed text-muted-foreground">
            {hasTrackers
              ? "All synced GitHub issue trackers are clear right now."
              : "Add a project whose remote is on a supported tracker."}
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
          <div className="mx-auto max-w-[920px] space-y-2">
            {items.map(({ projectName, repoSlug, item }) => (
              <div
                key={`${repoSlug ?? projectName}-iss-${item.number}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-card px-4 py-3 transition-colors hover:border-white/[0.15]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <CircleDot className="h-4 w-4 shrink-0 text-amber-400" />
                    <button
                      type="button"
                      onClick={() => openLink(item.htmlUrl)}
                      className="truncate text-left text-[13.5px] font-medium text-foreground hover:text-primary"
                    >
                      {item.title}
                    </button>
                    <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground">
                      #{item.number}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                    <span>{repoSlug ?? projectName}</span>
                    <span>·</span>
                    <span>by @{item.author}</span>
                    {item.labels.map((lb) => (
                      <span key={lb} className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10.5px] text-foreground/80">
                        {lb}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openLink(item.htmlUrl)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                    title="Open link"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void workOnIssue(item)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Solve in thread</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Full centered T3 Code Usage Modal matching Screenshot 5 1:1:
 * `Usage / All environments v / All providers v` + `Cost | Tokens | Limits` + Refresh + Close
 */
export function UsageModal() {
  const open = useAppStore((s) => s.usagePopoverOpen);
  const setOpen = useAppStore((s) => s.setUsagePopoverOpen);
  const usageStats = useAppStore((s) => s.usageStats);
  const settings = useAppStore((s) => s.settings);
  const cliStatuses = useAppStore((s) => s.cliStatuses);
  const refreshExtras = useAppStore((s) => s.refreshExtras);
  const refreshCliStatuses = useAppStore((s) => s.refreshCliStatuses);
  const openSettings = useAppStore((s) => s.openSettings);

  const [tab, setTab] = useState<"cost" | "tokens" | "limits">("limits");
  const [envFilter, setEnvFilter] = useState("all");
  const [provFilter, setProvFilter] = useState("all");
  const [refreshing, setRefreshing] = useState(false);

  if (!open) return null;

  const profile = evaluateProfile(
    settings?.profile?.totalRequests ?? 0,
    settings?.profile?.totalXp ?? 0,
  );

  const promptTokens = usageStats?.totalPromptTokens ?? 0;
  const completionTokens = usageStats?.totalCompletionTokens ?? 0;
  // Rough blended estimate ($2.5/1M input, $10/1M output)
  const estCostUsd = (promptTokens / 1_000_000) * 2.5 + (completionTokens / 1_000_000) * 10.0;

  const readyCli = Object.values(cliStatuses).filter((c) => {
    if (provFilter !== "all" && c.providerId !== provFilter) return false;
    return c.installed;
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshExtras(), refreshCliStatuses()]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(88vh,860px)] w-[min(1260px,96vw)] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-background shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
      >
        {/* Header matching Screenshot 5 1:1 */}
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
          <div className="flex items-center gap-2 text-[13px]">
            <span className="font-medium text-foreground">Usage</span>
            <span className="text-muted-foreground/50">/</span>
            <select
              value={envFilter}
              onChange={(e) => setEnvFilter(e.target.value)}
              className="rounded-md bg-transparent py-0.5 text-[13px] font-medium text-foreground outline-none hover:bg-white/[0.06]"
            >
              <option value="all" className="bg-[#1a141d]">All environments</option>
              {(settings?.environments ?? []).map((env) => (
                <option key={env.id} value={env.id} className="bg-[#1a141d]">
                  {env.name}
                </option>
              ))}
            </select>
            <span className="text-muted-foreground/50">/</span>
            <select
              value={provFilter}
              onChange={(e) => setProvFilter(e.target.value)}
              className="rounded-md bg-transparent py-0.5 text-[13px] font-medium text-foreground outline-none hover:bg-white/[0.06]"
            >
              <option value="all" className="bg-[#1a141d]">All providers</option>
              {(settings?.providers ?? [])
                .filter((p) => p.enabled)
                .map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#1a141d]">
                    {p.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            {/* Segmented Cost | Tokens | Limits switch matching Screenshot 5 */}
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-card p-0.5 text-[12px]">
              {(["cost", "tokens", "limits"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                    tab === t
                      ? "bg-[#312437] font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              title="Refresh telemetry"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close usage"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Tab Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-12 py-8">
          {tab === "limits" && (
            <div className="space-y-4">
              {readyCli.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  No provider on the selected environments reports subscription limits.
                </p>
              ) : (
                <>
                  <p className="text-[12.5px] text-muted-foreground">
                    Connected CLI providers on this machine (live subscription quota telemetry is reported by the provider CLI when available).
                  </p>
                  <div className="grid gap-3 md:grid-cols-2">
                    {readyCli.map((st) => (
                      <div key={st.providerId} className="rounded-xl border border-white/[0.08] bg-card p-4">
                        <div className="flex items-center justify-between">
                          <div className="text-[13.5px] font-semibold capitalize text-foreground">
                            {st.kind} CLI
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              st.status === "ready"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {st.status === "ready" ? "Authenticated" : st.status}
                          </span>
                        </div>
                        <div className="mt-1.5 font-mono text-[11.5px] text-muted-foreground">
                          {st.version ?? "installed"} · {st.accountLabel ?? "Local session"}
                        </div>
                        <div className="mt-2 text-[12px] text-muted-foreground/90">{st.message}</div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "tokens" && (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-white/[0.08] bg-card p-4">
                  <div className="text-[12px] text-muted-foreground">Prompt tokens</div>
                  <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-foreground">
                    {promptTokens.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-card p-4">
                  <div className="text-[12px] text-muted-foreground">Completion tokens</div>
                  <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-foreground">
                    {completionTokens.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-card p-4">
                  <div className="text-[12px] text-muted-foreground">Threads / Messages</div>
                  <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-foreground">
                    {usageStats?.totalThreads ?? 0} / {usageStats?.totalMessages ?? 0}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-card p-4">
                  <div className="text-[12px] text-muted-foreground">File revisions</div>
                  <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-foreground">
                    {usageStats?.totalRevisions ?? 0}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "cost" && (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.08] bg-card p-5">
                  <div className="text-[12px] text-muted-foreground">Estimated local API spend</div>
                  <div className="mt-1 font-mono text-[28px] font-semibold tabular-nums text-foreground">
                    ${estCostUsd.toFixed(4)}
                  </div>
                  <div className="mt-1 text-[11.5px] text-muted-foreground">
                    Based on {(promptTokens + completionTokens).toLocaleString()} recorded tokens across all local threads.
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    openSettings("threads");
                  }}
                  className="flex items-center gap-4 rounded-xl border border-white/[0.08] bg-card p-5 text-left transition-colors hover:border-primary/40"
                >
                  <img
                    src={profile.tier.iconUrl}
                    alt={profile.tier.nameEn}
                    className="h-12 w-12 shrink-0 object-contain"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold" style={{ color: profile.tier.secondaryHex }}>
                      Level {profile.level} · {profile.tier.nameEn}
                    </div>
                    <div className="mt-0.5 text-[12px] text-muted-foreground">
                      {profile.totalRequests} requests · {profile.totalXp.toLocaleString()} XP
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(4, Math.round(profile.progressFraction * 100))}%`,
                          background: `linear-gradient(90deg, ${profile.tier.accentHex}, ${profile.tier.secondaryHex})`,
                        }}
                      />
                    </div>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
