export interface HeroAbilityMeta {
  name: string;
  desc: string;
  icon: string;
}

export interface HeroVisualProfile {
  agentId: string;
  title: string;
  tagline: string;
  accentHex: string;
  avatar: string;
  miniIcon: string;
  cutout: string;
  signatureItem: { name: string; icon: string };
  abilities: HeroAbilityMeta[];
}

export const HERO_VISUALS: Record<string, HeroVisualProfile> = {
  main: {
    agentId: "main",
    title: "Invoker KX3",
    tagline: "Primary Autonomous Full-Stack & Systems Harness",
    accentHex: "#c9377a",
    avatar: "/kx3-icon.png",
    miniIcon: "/assets/heroes/ic_launcher_invoker_fg.png",
    cutout: "/assets/heroes/ic_launcher_invoker_fg.png",
    signatureItem: { name: "Divine Rapier", icon: "/assets/heroes/item_divine_rapier.png" },
    abilities: [
      { name: "Quas · Inspect", desc: "Deep codebase & AST survey", icon: "/assets/heroes/ic_dota_talents.png" },
      { name: "Wex · Execute", desc: "Fast atomic edits & MCP calls", icon: "/assets/heroes/item_blink_dagger.png" },
      { name: "Exort · Verify", desc: "Real compiler & test gate proof", icon: "/assets/heroes/item_ethereal_blade.png" },
      { name: "Invoke · Orchestrate", desc: "Multi-provider & skill synthesis", icon: "/assets/heroes/item_eye_of_skadi.png" },
    ],
  },
  special_morphling: {
    agentId: "special_morphling",
    title: "Morphling",
    tagline: "Adaptive UI Craft & Architecture Synthesis",
    accentHex: "#38bdf8",
    avatar: "/assets/heroes/avatar_morphling.jpg",
    miniIcon: "/assets/heroes/icon_hero_morphling.jpg",
    cutout: "/assets/heroes/hero_morphling_cutout.png",
    signatureItem: { name: "Ethereal Blade", icon: "/assets/heroes/item_ethereal_blade.png" },
    abilities: [
      { name: "Waveform", desc: "Rapid cross-file refactors", icon: "/assets/heroes/ability_morph_waveform.png" },
      { name: "Adaptive Strike (AGI)", desc: "High-precision UI polish", icon: "/assets/heroes/ability_morph_adaptive_agi.png" },
      { name: "Adaptive Strike (STR)", desc: "Heavy backend architecture", icon: "/assets/heroes/ability_morph_adaptive_str.png" },
      { name: "Morph", desc: "Mirror any reference design 1:1", icon: "/assets/heroes/ability_morph_ult.png" },
    ],
  },
  special_antimage: {
    agentId: "special_antimage",
    title: "Anti-Mage",
    tagline: "Zero-Bloat Auditor, Security & Surgical Bug Hunter",
    accentHex: "#a855f7",
    avatar: "/assets/heroes/avatar_antimage.jpg",
    miniIcon: "/assets/heroes/icon_hero_antimage.webp",
    cutout: "/assets/heroes/hero_antimage_cutout.png",
    signatureItem: { name: "Manta Style", icon: "/assets/heroes/item_manta_style.png" },
    abilities: [
      { name: "Mana Break", desc: "Strip dead code & bloat", icon: "/assets/heroes/ability_am_manabreak.png" },
      { name: "Blink", desc: "Jump straight to root cause", icon: "/assets/heroes/ability_am_blink.png" },
      { name: "Counterspell", desc: "Harden security & edge cases", icon: "/assets/heroes/ability_am_counterspell.png" },
      { name: "Mana Void", desc: "Eliminate regressions cleanly", icon: "/assets/heroes/ability_am_manavoid.png" },
    ],
  },
  special_phantom_lancer: {
    agentId: "special_phantom_lancer",
    title: "Phantom Lancer",
    tagline: "Parallel Multi-File Feature Builder",
    accentHex: "#f59e0b",
    avatar: "/assets/heroes/avatar_phantom_lancer.png",
    miniIcon: "/assets/heroes/icon_hero_phantom_lancer.jpg",
    cutout: "/assets/heroes/hero_phantom_lancer_cutout.png",
    signatureItem: { name: "Diffusal Blade", icon: "/assets/heroes/item_diffusal_blade.png" },
    abilities: [
      { name: "Spirit Lance", desc: "Targeted module scaffolding", icon: "/assets/heroes/ability_pl_lance.png" },
      { name: "Doppelganger", desc: "Safe branching & worktrees", icon: "/assets/heroes/ability_pl_doppel.png" },
      { name: "Phantom Rush", desc: "Fast batched edits", icon: "/assets/heroes/ability_pl_rush.png" },
      { name: "Juxtapose", desc: "Parallel agent task fan-out", icon: "/assets/heroes/ability_pl_juxtapose.png" },
    ],
  },
  special_tinker: {
    agentId: "special_tinker",
    title: "Tinker",
    tagline: "Systems Diagnostics, Compilers & Automation",
    accentHex: "#fbbf24",
    avatar: "/assets/heroes/avatar_tinker.png",
    miniIcon: "/assets/heroes/icon_hero_tinker.jpg",
    cutout: "/assets/heroes/hero_tinker_cutout.png",
    signatureItem: { name: "Blink Dagger", icon: "/assets/heroes/item_blink_dagger.png" },
    abilities: [
      { name: "Laser", desc: "Pinpoint compiler diagnostics", icon: "/assets/heroes/ability_tinker_laser.png" },
      { name: "Defense Matrix", desc: "Strict type & runtime guards", icon: "/assets/heroes/ability_tinker_matrix.png" },
      { name: "March of Machines", desc: "CI/CD & automated test runs", icon: "/assets/heroes/ability_tinker_march.png" },
      { name: "Rearm", desc: "Iterative build-verify loop", icon: "/assets/heroes/ability_tinker_rearm.png" },
    ],
  },
  special_terrorblade: {
    agentId: "special_terrorblade",
    title: "Terrorblade",
    tagline: "Low-Level Rust/C++ & Hot-Loop Performance",
    accentHex: "#f43f5e",
    avatar: "/assets/heroes/avatar_terrorblade.png",
    miniIcon: "/assets/heroes/icon_hero_terrorblade.jpg",
    cutout: "/assets/heroes/hero_terrorblade_cutout.png",
    signatureItem: { name: "Eye of Skadi", icon: "/assets/heroes/item_eye_of_skadi.png" },
    abilities: [
      { name: "Reflection", desc: "Profile & benchmark hot paths", icon: "/assets/heroes/ability_tb_reflection.png" },
      { name: "Conjure Image", desc: "Zero-copy memory layouts", icon: "/assets/heroes/ability_tb_conjure.png" },
      { name: "Metamorphosis", desc: "Native Rust/WASM acceleration", icon: "/assets/heroes/ability_tb_meta.png" },
      { name: "Sunder", desc: "Swap legacy bottlenecks cleanly", icon: "/assets/heroes/ability_tb_sunder.png" },
    ],
  },
};
