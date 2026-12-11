import type { CustomSearch } from "../types/settings";

export interface SearchPreset {
  id: string;
  name: string;
  template: CustomSearch;
}

export const SEARCH_PRESETS: SearchPreset[] = [
  {
    id: "perplexity",
    name: "Perplexity Sonar",
    template: {
      url: "https://api.perplexity.ai/chat/completions",
      method: "POST",
      apiKey: "",
      headers: [{ name: "Authorization", value: "Bearer {key}" }],
      body: '{"model":"sonar","messages":[{"role":"user","content":"{query}"}]}',
      resultsPath: "search_results",
      titleField: "title",
      linkField: "url",
      snippetFields: "snippet,date",
    },
  },
  {
    id: "tavily",
    name: "Tavily",
    template: {
      url: "https://api.tavily.com/search",
      method: "POST",
      apiKey: "",
      headers: [{ name: "Authorization", value: "Bearer {key}" }],
      body: '{"query":"{query}","max_results":{count},"search_depth":"basic"}',
      resultsPath: "results",
      titleField: "title",
      linkField: "url",
      snippetFields: "content",
    },
  },
  {
    id: "brave",
    name: "Brave Search",
    template: {
      url: "https://api.search.brave.com/res/v1/web/search?q={query}&count={count}",
      method: "GET",
      apiKey: "",
      headers: [
        { name: "Accept", value: "application/json" },
        { name: "X-Subscription-Token", value: "{key}" },
      ],
      body: "",
      resultsPath: "web.results",
      titleField: "title",
      linkField: "url",
      snippetFields: "description",
    },
  },
  {
    id: "serper",
    name: "Serper (Google)",
    template: {
      url: "https://google.serper.dev/search",
      method: "POST",
      apiKey: "",
      headers: [{ name: "X-API-KEY", value: "{key}" }],
      body: '{"q":"{query}","num":{count}}',
      resultsPath: "organic",
      titleField: "title",
      linkField: "link",
      snippetFields: "snippet",
    },
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    template: {
      url: "https://api.firecrawl.dev/v1/search",
      method: "POST",
      apiKey: "",
      headers: [{ name: "Authorization", value: "Bearer {key}" }],
      body: '{"query":"{query}","limit":{count}}',
      resultsPath: "data",
      titleField: "title",
      linkField: "url",
      snippetFields: "description,markdown",
    },
  },
  {
    id: "exa",
    name: "Exa",
    template: {
      url: "https://api.exa.ai/search",
      method: "POST",
      apiKey: "",
      headers: [{ name: "x-api-key", value: "{key}" }],
      body: '{"query":"{query}","numResults":{count},"type":"auto","contents":{"highlights":true}}',
      resultsPath: "results",
      titleField: "title",
      linkField: "url",
      snippetFields: "highlights,text",
    },
  },
];
