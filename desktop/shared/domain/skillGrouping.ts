import type { SkillEntry } from "../types/harness";

export interface SkillGroup {
  id: string;
  label: string;
  isPack: boolean;
  skills: SkillEntry[];
  enabledCount: number;
}

function formatPackLabel(prefix: string): string {
  const known: Record<string, string> = {
    firecrawl: "Firecrawl",
    higgsfield: "Higgsfield",
    caveman: "Caveman",
    ponytail: "Ponytail",
    understand: "Understand",
    cloudflare: "Cloudflare",
    sandbox: "Cloudflare Sandbox",
    vercel: "Vercel",
    workers: "Cloudflare Workers",
    archify: "Archify",
  };
  if (known[prefix]) return known[prefix];
  return prefix.charAt(0).toUpperCase() + prefix.slice(1);
}

/**
 * Groups skills that share a common namespace prefix (e.g., `firecrawl` + `firecrawl-*` -> 1 collapsible Firecrawl pack).
 * Skills whose prefix appears >= 2 times become a named pack; standalone skills are returned cleanly in a singletons group.
 */
export function groupSkillsByPack(skills: SkillEntry[]): SkillGroup[] {
  const prefixCounts = new Map<string, number>();
  const prefixOf = (name: string): string => {
    const idx = name.indexOf("-");
    return idx > 0 ? name.slice(0, idx) : name;
  };

  for (const sk of skills) {
    const p = prefixOf(sk.name);
    prefixCounts.set(p, (prefixCounts.get(p) ?? 0) + 1);
  }

  const packBuckets = new Map<string, SkillEntry[]>();
  const singletons: SkillEntry[] = [];

  for (const sk of skills) {
    const p = prefixOf(sk.name);
    if ((prefixCounts.get(p) ?? 0) >= 2) {
      const list = packBuckets.get(p) ?? [];
      list.push(sk);
      packBuckets.set(p, list);
    } else {
      singletons.push(sk);
    }
  }

  const groups: SkillGroup[] = Array.from(packBuckets.entries())
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([prefix, list]) => {
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name));
      return {
        id: prefix,
        label: formatPackLabel(prefix),
        isPack: true,
        skills: sorted,
        enabledCount: sorted.filter((s) => s.enabled).length,
      };
    });

  if (singletons.length > 0) {
    const sorted = [...singletons].sort((a, b) => a.name.localeCompare(b.name));
    groups.push({
      id: "__standalone__",
      label: "Отдельные навыки",
      isPack: false,
      skills: sorted,
      enabledCount: sorted.filter((s) => s.enabled).length,
    });
  }

  return groups;
}
