/**
 * Pure browser-side scripts & HTML transforms shared between Main process and Renderer
 * (zero Node.js dependencies).
 */

export function buildDesignExtractScript(): string {
  return `(() => {
    const surfaces = [];
    const textColors = [];
    const borderColors = [];
    const accentColors = [];
    const fontFamilies = [];
    const fontSizes = [];
    const fontWeights = [];
    const lineHeights = [];
    const radii = [];
    const shadows = [];
    const cssVariables = {};
    const keyframes = [];

    try {
      const rootStyle = getComputedStyle(document.documentElement);
      for (let i = 0; i < rootStyle.length; i++) {
        const prop = rootStyle[i];
        if (prop && prop.startsWith("--")) {
          const val = rootStyle.getPropertyValue(prop).trim();
          if (val) cssVariables[prop] = val;
        }
      }
    } catch {}

    try {
      for (const sheet of Array.from(document.styleSheets || [])) {
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }
        for (const r of Array.from(rules || [])) {
          if (r.type === CSSRule.KEYFRAMES_RULE && r.name) {
            keyframes.push(r.name);
          }
        }
      }
    } catch {}

    const allEls = Array.from(document.querySelectorAll("body, header, nav, main, section, aside, footer, article, div, h1, h2, h3, p, button, a, input"));
    const sample = allEls.slice(0, 260);
    for (const el of sample) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") surfaces.push(cs.backgroundColor);
      if (cs.color) textColors.push(cs.color);
      if (cs.borderTopColor && cs.borderTopWidth !== "0px") borderColors.push(cs.borderTopColor);
      if (el.tagName === "BUTTON" || el.tagName === "A") {
        if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") accentColors.push(cs.backgroundColor);
        if (cs.color) accentColors.push(cs.color);
      }
      if (cs.fontFamily) fontFamilies.push(cs.fontFamily);
      if (cs.fontSize) fontSizes.push(cs.fontSize);
      if (cs.fontWeight) fontWeights.push(cs.fontWeight);
      if (cs.lineHeight && cs.lineHeight !== "normal") lineHeights.push(cs.lineHeight);
      if (cs.borderRadius && cs.borderRadius !== "0px") radii.push(cs.borderRadius);
      if (cs.boxShadow && cs.boxShadow !== "none") shadows.push(cs.boxShadow);
    }

    let nodeBudget = 110;
    const walk = (el, depth) => {
      if (!el || depth > 5 || nodeBudget <= 0) return null;
      const tag = el.tagName ? el.tagName.toLowerCase() : "";
      if (!tag || ["script", "style", "noscript", "svg", "path", "meta", "link"].includes(tag)) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) return null;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return null;
      nodeBudget--;
      const ownText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => (n.textContent || "").trim())
        .filter(Boolean)
        .join(" ")
        .slice(0, 90);
      const children = [];
      for (const ch of Array.from(el.children || [])) {
        const sub = walk(ch, depth + 1);
        if (sub) children.push(sub);
        if (children.length >= 16 || nodeBudget <= 0) break;
      }
      return {
        tag,
        id: el.id || undefined,
        role: el.getAttribute("role") || undefined,
        classes: typeof el.className === "string" ? el.className.split(/\\s+/).filter(Boolean).slice(0, 6) : undefined,
        text: ownText || undefined,
        rect: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        },
        layout: {
          display: cs.display,
          flexDirection: cs.display.includes("flex") ? cs.flexDirection : undefined,
          gridTemplateColumns: cs.display.includes("grid") ? cs.gridTemplateColumns : undefined,
          gap: cs.gap && cs.gap !== "normal" && cs.gap !== "0px" ? cs.gap : undefined,
          padding: cs.padding && cs.padding !== "0px" ? cs.padding : undefined,
          background: cs.backgroundColor !== "rgba(0, 0, 0, 0)" ? cs.backgroundColor : undefined,
          color: cs.color,
          borderRadius: cs.borderRadius !== "0px" ? cs.borderRadius : undefined,
        },
        children: children.length > 0 ? children : undefined,
      };
    };

    const blueprint = [];
    for (const ch of Array.from(document.body?.children || [])) {
      const n = walk(ch, 0);
      if (n) blueprint.push(n);
    }

    const inlineSvgs = [];
    const seenSvg = new Set();
    for (const svg of Array.from(document.querySelectorAll("svg")).slice(0, 40)) {
      const r = svg.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) continue;
      const html = svg.outerHTML;
      if (!html || html.length > 65000 || seenSvg.has(html)) continue;
      seenSvg.add(html);
      inlineSvgs.push({ html, width: Math.round(r.width), height: Math.round(r.height) });
      if (inlineSvgs.length >= 24) break;
    }

    const imageUrls = [];
    const seenImg = new Set();
    for (const img of Array.from(document.querySelectorAll("img")).slice(0, 40)) {
      const src = img.currentSrc || img.src || "";
      if (!/^https?:\\/\\//i.test(src) || seenImg.has(src)) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 12 || r.height < 12) continue;
      seenImg.add(src);
      imageUrls.push({ url: src, width: Math.round(r.width), height: Math.round(r.height) });
      if (imageUrls.length >= 16) break;
    }

    return {
      url: location.href,
      title: document.title || location.hostname,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      cssVariables,
      surfaces,
      textColors,
      borderColors,
      accentColors,
      fontFamilies,
      fontSizes,
      fontWeights,
      lineHeights,
      radii,
      shadows,
      keyframes,
      blueprint,
      inlineSvgs,
      imageUrls,
    };
  })()`;
}

export function buildElementPickerScript(): string {
  return `(() => {
    if (window.__KX3_PICKER_CLEANUP__) {
      window.__KX3_PICKER_CLEANUP__();
      return { active: false };
    }
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:1.5px solid #818cf8;background:rgba(129,140,248,0.14);border-radius:4px;transition:all 60ms ease-out;";
    const badge = document.createElement("div");
    badge.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;background:#09090b;color:#f4f4f6;border:1px solid rgba(255,255,255,0.16);font:11px/1.3 ui-monospace,monospace;padding:3px 7px;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,0.45);";
    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(badge);
    let lastEl = null;

    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === overlay || el === badge) return;
      lastEl = el;
      const r = el.getBoundingClientRect();
      overlay.style.left = r.left + "px";
      overlay.style.top = r.top + "px";
      overlay.style.width = r.width + "px";
      overlay.style.height = r.height + "px";
      const tag = el.tagName.toLowerCase() + (el.id ? "#" + el.id : "");
      badge.textContent = tag + " · " + Math.round(r.width) + "×" + Math.round(r.height);
      badge.style.left = Math.max(8, Math.min(window.innerWidth - 220, r.left)) + "px";
      badge.style.top = Math.max(8, r.top - 26) + "px";
    };

    const cleanup = () => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      overlay.remove();
      badge.remove();
      delete window.__KX3_PICKER_CLEANUP__;
    };

    const onKey = (e) => {
      if (e.key === "Escape") {
        cleanup();
        console.log("__KX3_PICKER__:" + JSON.stringify({ cancelled: true }));
      }
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = lastEl || e.target;
      if (target && target instanceof Element) {
        const cs = getComputedStyle(target);
        const r = target.getBoundingClientRect();
        const payload = {
          tag: target.tagName.toLowerCase(),
          id: target.id || "",
          classes: typeof target.className === "string" ? target.className : "",
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
          styles: {
            display: cs.display,
            flexDirection: cs.flexDirection,
            gridTemplateColumns: cs.gridTemplateColumns,
            gap: cs.gap,
            padding: cs.padding,
            margin: cs.margin,
            background: cs.backgroundColor,
            color: cs.color,
            border: cs.border,
            borderRadius: cs.borderRadius,
            boxShadow: cs.boxShadow,
            fontFamily: cs.fontFamily,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            lineHeight: cs.lineHeight,
          },
          outerHtmlSnippet: target.outerHTML.slice(0, 2800),
          url: location.href,
        };
        cleanup();
        console.log("__KX3_PICKER__:" + JSON.stringify(payload));
      } else {
        cleanup();
      }
    };

    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    window.__KX3_PICKER_CLEANUP__ = cleanup;
    return { active: true };
  })()`;
}

/**
 * Injects an offline local ES importmap for `three` and rewrites CDN Three.js imports
 * so agent-built Three.js 3D artifacts work 100% offline inside the Artifacts Sandbox iframe.
 */
export function injectOfflineThreeImportMap(
  html: string,
  threeModuleUrl = "/vendor/three.module.js",
  includeFpsBridge = true,
): string {
  let out = html;

  out = out.replace(
    /(from\s+["'])https?:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net\/npm|esm\.sh|cdn\.skypack\.dev)\/three(?:@[^/"']+)?(?:\/build\/three\.module(?:\.min)?\.js)?(["'])/gi,
    "$1three$2",
  );

  const mentionsThree =
    /\bfrom\s+["']three["']/.test(out) ||
    /\bimport\s*\(\s*["']three["']\s*\)/.test(out) ||
    /\bTHREE\b/.test(out);

  const importMapTag = `<script type="importmap">{"imports":{"three":"${threeModuleUrl}"}}</script>`;
  const bridgeScript = includeFpsBridge
    ? `<script>(function(){try{var origErr=console.error,origWarn=console.warn;console.error=function(){try{parent.postMessage({__kx3Sandbox:1,kind:"console",level:"error",text:Array.from(arguments).map(String).join(" ")},"*")}catch(e){}return origErr.apply(console,arguments)};console.warn=function(){try{parent.postMessage({__kx3Sandbox:1,kind:"console",level:"warn",text:Array.from(arguments).map(String).join(" ")},"*")}catch(e){}return origWarn.apply(console,arguments)};window.addEventListener("error",function(ev){try{parent.postMessage({__kx3Sandbox:1,kind:"console",level:"error",text:ev.message||"Runtime error"},"*")}catch(e){}});var frames=0,last=performance.now();function tick(now){frames++;if(now-last>=500){var fps=Math.round((frames*1000)/(now-last));frames=0;last=now;try{parent.postMessage({__kx3Sandbox:1,kind:"fps",fps:fps},"*")}catch(e){}}requestAnimationFrame(tick)}requestAnimationFrame(tick)}catch(e){}})();</script>`
    : "";

  const hasImportMap = /<script[^>]+type=["']importmap["']/i.test(out);
  const injectBlock = `${mentionsThree && !hasImportMap ? importMapTag : ""}${bridgeScript}`;
  if (!injectBlock) return out;

  if (/<head[^>]*>/i.test(out)) {
    return out.replace(/<head[^>]*>/i, (m) => `${m}\n${injectBlock}\n`);
  }
  if (/<html[^>]*>/i.test(out)) {
    return out.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${injectBlock}</head>\n`);
  }
  return `<!doctype html><html><head>${injectBlock}</head><body>${out}</body></html>`;
}
