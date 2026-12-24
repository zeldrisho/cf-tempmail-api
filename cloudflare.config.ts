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
      // Optional opt-out for local/public deployments: when "true", /api/*
      // stays open even if API_KEY is unset. Otherwise /api/* fails closed (503).
      // Local development defaults to open mode; deployed builds stay
      // fail-closed unless this value is changed to "true".
      ALLOW_PUBLIC_API: bindings.text(mode === "development" ? "true" : ""),
      // Optional default domain for GET /api/generate.
      DEFAULT_DOMAIN: bindings.text(""),
      // Messages older than this are purged by the hourly cron trigger.
      RETENTION_HOURS: bindings.text("24"),
    },
    // Preview uploads from Build Output do not support trigger definitions.
    ...(isPreview ? {} : { triggers: [triggers.scheduled({ schedule: "0 * * * *" })] }),
    // Email Routing catch-all is bound in the Cloudflare dashboard:
    // Email > Email Routing > Settings > Catch-all address > Send to a Worker.
  },
}));
