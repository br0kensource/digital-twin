import { defineConfig, type Plugin, UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { viteStaticCopy } from "vite-plugin-static-copy";

const ENV_PREFIX = "IMJS_";

/** Fully offline (build brief rule 1): @itwin/core-frontend injects a Google Fonts <link>; drop it at build time. */
const stripRemoteFonts = (): Plugin => ({
  name: "b12-strip-remote-fonts",
  enforce: "pre",
  transform(code, id) {
    if (!/IModeljs-css\.js$/.test(id)) return null;
    return code.replace("document.head.prepend(openSans);", "/* remote font link removed (offline) */");
  },
});

export default defineConfig((): UserConfig => {
  return {
    build: {
      chunkSizeWarningLimit: 9000, // Increase chunk size warning limit to avoid warnings for large chunks
    },
    server: {
      port: 3000,
      strictPort: true, // exit if port is already in use
    },
    plugins: [
      stripRemoteFonts(),
      react(),
      viteStaticCopy({
        targets: [
          {
            // copy assets from `@itwin` dependencies
            src: "./node_modules/**/@itwin/*/lib/public/*",
            dest: ".",
          },
        ],
      }),
      nodePolyfills({
        include: ["fs", "path"]
      })
    ],
    resolve: {
      alias: [
        {
          // Resolve SASS tilde imports.
          find: /^~(.*)$/,
          replacement: "$1",
        }
      ],
    },
    envPrefix: ENV_PREFIX
  };
});