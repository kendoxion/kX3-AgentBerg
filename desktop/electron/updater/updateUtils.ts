export interface ReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

/** Semver-ish compare (ignores build metadata, treats prerelease as lower than release). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.replace(/^v/i, "").trim().split("+")[0]!.split("-", 2);
    return { nums: (core ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0), pre: pre ?? "" };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

export type UpdateAssetKind = "portable" | "installer";

/** Picks the right Windows asset: portable build -> portable exe, installed -> NSIS Setup exe. */
export function pickWindowsAsset(
  assets: ReleaseAsset[],
  portable: boolean,
): { asset: ReleaseAsset; kind: UpdateAssetKind } | null {
  const exes = assets.filter((a) => /\.exe$/i.test(a.name ?? "") && a.browser_download_url);
  const isSetup = (a: ReleaseAsset) => /setup|installer/i.test(a.name ?? "");
  const isDesktop = (a: ReleaseAsset) => !/kx3-core|ag-|android/i.test(a.name ?? "");
  const candidates = exes.filter(isDesktop);
  const setup = candidates.find(isSetup);
  const port = candidates.find((a) => !isSetup(a));
  if (portable) {
    if (port) return { asset: port, kind: "portable" };
    return setup ? { asset: setup, kind: "installer" } : null;
  }
  if (setup) return { asset: setup, kind: "installer" };
  return port ? { asset: port, kind: "portable" } : null;
}
