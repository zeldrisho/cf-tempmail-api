import process from "node:process";
import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ isPreview, mode }) => ({
  worker: {
    name: "cf-tempmail-api",
    compatibilityDate: "2026-12-24",
    entrypoint,
    env: {
      // No hardcoded database id: `cf deploy` provisions the D1 database on
      // first deploy, which keeps the "Deploy to Cloudflare" button zero-config.
      DB: bindings.d1({ name: "cf-tempmail-api-db" }),
      // API_KEY is intentionally not declared with bindings.secret(): cf treats
      // secret() bindings as required and refuses to deploy a new Worker without
      // them. Set API_KEY with `cf workers secrets update` after deployment;
      // cf deploy keeps existing secrets (keepSecrets: true).
      // Workers Builds variables (or the CLI environment) supply these public
      // text bindings at build time. Production stays closed by default.
      ALLOW_PUBLIC_API: bindings.text(
        process.env.ALLOW_PUBLIC_API ?? (mode === "development" ? "true" : ""),
      ),
      DEFAULT_DOMAIN: bindings.text(process.env.DEFAULT_DOMAIN ?? ""),
      RETENTION_HOURS: bindings.text(process.env.RETENTION_HOURS ?? "24"),
    },
    // Preview uploads from Build Output do not support trigger definitions.
    ...(isPreview ? {} : { triggers: [triggers.scheduled({ schedule: "0 * * * *" })] }),
    // Email Routing catch-all is bound in the Cloudflare dashboard:
    // Email > Email Routing > Settings > Catch-all address > Send to a Worker.
  },
}));
