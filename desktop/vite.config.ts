import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    outDir: "dist-renderer",
    emptyOutDir: true,
    target: "esnext",
    sourcemap: false,
    chunkSizeWarningLimit: 3000,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("three")) return "chunk-three";
          if (id.includes("monaco-editor") || id.includes("@monaco-editor")) return "chunk-monaco";
          if (id.includes("@xterm")) return "chunk-xterm";
          if (id.includes("echarts") || id.includes("zrender")) return "chunk-echarts";
          if (id.includes("mermaid") || id.includes("cytoscape") || id.includes("dagre") || id.includes("elkjs")) {
            return "chunk-mermaid";
          }
          if (id.includes("shiki") || id.includes("@shikijs")) return "chunk-shiki";
          if (id.includes("react-dom") || id.includes("/react/") || id.includes("scheduler")) return "chunk-react";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
