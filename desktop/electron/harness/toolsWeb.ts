import { isCloudConnected, normalizedGatewayUrl } from "../../shared/domain/engineModeSwitcher";
import type { Kx3GatewayClient } from "../llm/gatewayClient";
import type { HttpPool } from "../llm/httpPool";
import type { AgentTool } from "./toolRegistry";

const BLOCKED_HOSTS = new Set(["169.254.169.254", "metadata.google.internal", "100.100.100.200"]);
const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);

function getByPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath) return obj;
  return dotPath.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object" && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function createWebTools(http: HttpPool, gateway: Kx3GatewayClient): AgentTool[] {
  const webSearch: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "web_search",
      description: "Searches the live web via God Mode /v1/search, Brave, SearXNG, custom preset (Perplexity/Tavily/Exa/Serper/Firecrawl), or DuckDuckGo.",
      parameters: {
        type: "object",
        required: ["query"],
        properties: {
          query: { type: "string" },
          count: { type: "integer", description: "Number of results (1..10, default 5)" },
        },
      },
    },
    async execute(args, ctx) {
      const query = String(args.query ?? "").trim();
      const count = Math.max(1, Math.min(10, Number(args.count ?? 5)));
      const { search } = ctx.settings.tools;

      // 1. Route through God Mode /v1/search if enabled & connected
      if (ctx.settings.cloud.routeSearchThroughBackend && isCloudConnected(ctx.settings.cloud)) {
        try {
          const gw = await gateway.search(normalizedGatewayUrl(ctx.settings.cloud), ctx.settings.cloud.accessToken, query, count);
          const lines = gw.results.map((r, i) => `${i + 1}. [${r.title}](${r.url})\n   ${r.snippet}`);
          return { output: (gw.answer ? `${gw.answer}\n\n` : "") + lines.join("\n") };
        } catch {
          // fall through to local search backend
        }
      }

      // 2. Custom preset search
      if (search.backend === "CUSTOM" && search.custom.url) {
        const fill = (s: string) =>
          s
            .replace(/\{query\}/g, encodeURIComponent(query))
            .replace(/\{count\}/g, String(count))
            .replace(/\{key\}/g, search.custom.apiKey);
        const url = fill(search.custom.url);
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        for (const h of search.custom.headers) {
          headers[h.name] = h.value.replace(/\{key\}/g, search.custom.apiKey);
        }
        const body =
          search.custom.method === "POST"
            ? search.custom.body
                .replace(/\{query\}/g, query.replace(/"/g, '\\"'))
                .replace(/\{count\}/g, String(count))
                .replace(/\{key\}/g, search.custom.apiKey)
            : undefined;
        const res = await http.fetchWithTimeout(url, { method: search.custom.method, headers, body, timeoutMs: 15_000 });
        if (!res.ok) return { output: `Custom search HTTP ${res.status}`, isError: true };
        const json = (await res.json()) as Record<string, unknown>;
        const arr = (getByPath(json, search.custom.resultsPath) as Array<Record<string, unknown>> | undefined) ?? [];
        const snippetKeys = search.custom.snippetFields.split(",").map((s) => s.trim());
        const formatted = arr.slice(0, count).map((item, idx) => {
          const title = String(item[search.custom.titleField] ?? "");
          const link = String(item[search.custom.linkField] ?? "");
          const snip = snippetKeys.map((k) => item[k]).find((v) => typeof v === "string" && v) ?? "";
          return `${idx + 1}. [${title || link}](${link})\n   ${String(snip).slice(0, 300)}`;
        });
        return { output: formatted.join("\n") || "No results." };
      }

      // 3. Brave API
      if (search.backend === "BRAVE_API" && search.apiKey) {
        const res = await http.fetchWithTimeout(
          `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`,
          { headers: { Accept: "application/json", "X-Subscription-Token": search.apiKey }, timeoutMs: 15_000 },
        );
        if (!res.ok) return { output: `Brave API HTTP ${res.status}`, isError: true };
        const data = (await res.json()) as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } };
        return {
          output:
            (data.web?.results ?? [])
              .slice(0, count)
              .map((r, i) => `${i + 1}. [${r.title ?? r.url}](${r.url})\n   ${r.description ?? ""}`)
              .join("\n") || "No results.",
        };
      }

      // 4. SearXNG
      if (search.backend === "SEARXNG" && search.searxngUrl) {
        const base = search.searxngUrl.replace(/\/+$/, "");
        const res = await http.fetchWithTimeout(`${base}/search?q=${encodeURIComponent(query)}&format=json`, { timeoutMs: 15_000 });
        if (!res.ok) return { output: `SearXNG HTTP ${res.status}`, isError: true };
        const data = (await res.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
        return {
          output:
            (data.results ?? [])
              .slice(0, count)
              .map((r, i) => `${i + 1}. [${r.title ?? r.url}](${r.url})\n   ${r.content ?? ""}`)
              .join("\n") || "No results.",
        };
      }

      // 5. Default DuckDuckGo HTML lightweight scrape
      const ddgRes = await http.fetchWithTimeout(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
        { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvokerKX3/2.1" }, timeoutMs: 15_000 },
      );
      const html = await ddgRes.text();
      const matches: string[] = [];
      const linkRx = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRx.exec(html)) !== null && matches.length < count) {
        let href = m[1];
        const uddg = href.match(/uddg=([^&]+)/);
        if (uddg) href = decodeURIComponent(uddg[1]);
        matches.push(`${matches.length + 1}. [${stripHtml(m[2])}](${href})`);
      }
      return { output: matches.length ? matches.join("\n") : `No DuckDuckGo results for "${query}".` };
    },
  };

  const readWebpage: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "read_webpage",
      description: "Reads a web page cleanly as Markdown/text via Jina Reader (default) or direct HTTP.",
      parameters: { type: "object", required: ["url"], properties: { url: { type: "string" } } },
    },
    async execute(args, ctx) {
      const targetUrl = String(args.url ?? "").trim();
      const { fetch: fetchCfg } = ctx.settings.tools;
      const headers: Record<string, string> = { "User-Agent": "InvokerKX3-Desktop/2.1" };
      let url = targetUrl;
      if (fetchCfg.backend === "JINA_READER") {
        url = `https://r.jina.ai/${targetUrl}`;
        if (fetchCfg.jinaApiKey) headers.Authorization = `Bearer ${fetchCfg.jinaApiKey}`;
      } else if (fetchCfg.backend === "CUSTOM" && fetchCfg.customUrl) {
        url = fetchCfg.customUrl.replace(/\{url\}/g, encodeURIComponent(targetUrl));
        if (fetchCfg.customApiKey) headers.Authorization = `Bearer ${fetchCfg.customApiKey}`;
      }
      const res = await http.fetchWithTimeout(url, { headers, timeoutMs: 20_000 });
      if (!res.ok) return { output: `Failed to fetch ${targetUrl}: HTTP ${res.status}`, isError: true };
      const raw = await res.text();
      const clean = fetchCfg.backend === "DIRECT" ? stripHtml(raw) : raw;
      return { output: clean.slice(0, 22_000) };
    },
  };

  const getWeather: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "get_weather",
      description: "Gets current weather and multi-day forecast for a city using Open-Meteo.",
      parameters: {
        type: "object",
        required: ["location"],
        properties: {
          location: { type: "string" },
          days: { type: "integer", description: "Forecast days (1..7, default 3)" },
        },
      },
    },
    async execute(args, ctx) {
      const loc = String(args.location ?? "").trim();
      const days = Math.max(1, Math.min(7, Number(args.days ?? 3)));
      const geoRes = await http.fetchWithTimeout(
        `${ctx.settings.tools.weather.geocodingUrl}?name=${encodeURIComponent(loc)}&count=1`,
        { timeoutMs: 10_000 },
      );
      const geo = (await geoRes.json()) as { results?: Array<{ name: string; country?: string; latitude: number; longitude: number }> };
      const place = geo.results?.[0];
      if (!place) return { output: `Location "${loc}" not found.`, isError: true };
      const wRes = await http.fetchWithTimeout(
        `${ctx.settings.tools.weather.forecastUrl}?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=${days}&timezone=auto`,
        { timeoutMs: 10_000 },
      );
      const w = (await wRes.json()) as {
        current?: { temperature_2m?: number; relative_humidity_2m?: number; wind_speed_10m?: number };
        daily?: { time?: string[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_sum?: number[] };
      };
      const lines = [
        `Weather for ${place.name}${place.country ? `, ${place.country}` : ""}:`,
        `Now: ${w.current?.temperature_2m ?? "?"}°C · Humidity ${w.current?.relative_humidity_2m ?? "?"}% · Wind ${w.current?.wind_speed_10m ?? "?"} km/h`,
        "",
        "Forecast:",
        ...(w.daily?.time ?? []).map(
          (d, i) => `- ${d}: ${w.daily?.temperature_2m_min?.[i]}°C .. ${w.daily?.temperature_2m_max?.[i]}°C (precip ${w.daily?.precipitation_sum?.[i]} mm)`,
        ),
      ];
      return { output: lines.join("\n") };
    },
  };

  const httpRequest: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "http_request",
      description: "Sends an HTTP REST request (GET/POST/PUT/PATCH/DELETE/HEAD) with cloud metadata SSRF blocking.",
      parameters: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string" },
          method: { type: "string" },
          headers: { type: "string", description: "Optional JSON object of headers" },
          body: { type: "string" },
          content_type: { type: "string" },
        },
      },
    },
    async execute(args) {
      const rawUrl = String(args.url ?? "").trim();
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return { output: `Invalid URL: ${rawUrl}`, isError: true };
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return { output: "Only http:// and https:// URLs are allowed.", isError: true };
      }
      if (BLOCKED_HOSTS.has(parsed.hostname.toLowerCase())) {
        return { output: `Requests to '${parsed.hostname}' are blocked for safety.`, isError: true };
      }
      const method = String(args.method ?? "GET").toUpperCase();
      if (!ALLOWED_METHODS.has(method)) return { output: `Unsupported method: ${method}`, isError: true };

      const headers: Record<string, string> = { "User-Agent": "InvokerKX3-Harness/2.1" };
      if (args.content_type || args.body) headers["Content-Type"] = String(args.content_type ?? "application/json");
      if (typeof args.headers === "string" && args.headers.trim()) {
        const parsedH = JSON.parse(args.headers) as Record<string, string>;
        for (const [k, v] of Object.entries(parsedH)) {
          if (k && typeof v === "string" && !k.includes("\n") && !v.includes("\n")) headers[k] = v;
        }
      }

      const res = await http.fetchWithTimeout(rawUrl, {
        method,
        headers,
        body: ["POST", "PUT", "PATCH"].includes(method) ? String(args.body ?? "") : undefined,
        timeoutMs: 20_000,
      });
      const buf = Buffer.from(await res.arrayBuffer()).subarray(0, 64 * 1024);
      const bodyStr = buf.toString("utf8").slice(0, 16_000);
      return {
        output: `HTTP ${res.status} ${res.statusText}\nURL: ${res.url}\nContent-Type: ${res.headers.get("content-type") ?? ""}\n\n${bodyStr || "(empty body)"}`,
        isError: !res.ok,
      };
    },
  };

  return [webSearch, readWebpage, getWeather, httpRequest];
}
