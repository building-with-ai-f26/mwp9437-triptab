import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Which build this is (C57, Mike's call 11/24). Each build gets its own id, baked into the app as
 * __BUILD_ID__ and written to version.json beside it. A tab left open asks for version.json now and
 * then; a different id means triptab.org has been updated, and the app offers a reload. The dev
 * server answers version.json too, so the click-through can check the note.
 */
const id = Date.now().toString(36);
function buildVersion(): Plugin {
  return {
    name: "triptab-build-version",
    config: () => ({ define: { __BUILD_ID__: JSON.stringify(id) } }),
    configureServer(server) {
      server.middlewares.use("/version.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify({ id }));
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ id }) });
    },
  };
}

/**
 * The home screen app's service worker (12/22): sw/sw.js with this build's id and files written in,
 * saved as /sw.js. The map is left out: it's most of a megabyte and draws nothing offline. Only a
 * build has a service worker; the dev server never does.
 */
function serviceWorker(): Plugin {
  return {
    name: "triptab-service-worker",
    apply: "build",
    enforce: "post",
    async generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find((f) => f.type === "chunk" && f.isEntry)?.fileName;
      if (!entry) this.error("No entry file to write into sw.js");
      const files = Object.keys(bundle)
        .filter((f) => /^assets\/.+\.(js|css)$/.test(f) && !f.startsWith("assets/TripMap-"))
        .map((f) => `/${f}`);
      const source = (await this.fs.readFile("sw/sw.js", { encoding: "utf8" }))
        .replace("__BUILD__", id)
        .replace("__ENTRY__", entry!)
        .replace("__FILES__", JSON.stringify([...files, "/manifest.webmanifest", "/icons/icon-192.png"]));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

/**
 * Stops a build whose glass has lost its blur (12/24). The CSS minifier drops `backdrop-filter` when
 * the -webkit- line is written after it, and Chrome ignores the -webkit- one, so words showed through
 * the bars on triptab.org while the dev server looked right. Write the -webkit- line first.
 */
function glassKeepsItsBlur(): Plugin {
  return {
    name: "triptab-glass-blur",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".css")) continue;
        for (const [rule] of String(file.source).matchAll(/[^{}]*\{[^{}]*\}/g)) {
          if (rule.includes("-webkit-backdrop-filter:") && !/[;{]backdrop-filter:/.test(rule)) {
            this.error(`Lost backdrop-filter, so no blur in Chrome: ${rule.slice(0, 80)}`);
          }
        }
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), buildVersion(), serviceWorker(), glassKeepsItsBlur()],
  server: { port: 5173 },
  test: {
    // Live tests hit the real Supabase project; they run with `npm run test:rls`, not `npm test`.
    exclude: ["**/node_modules/**", "**/dist/**", "**/*.live.test.ts"],
  },
});
