import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import { withRegionalCache } from "@opennextjs/cloudflare/overrides/incremental-cache/regional-cache";

// Without an incremental cache OpenNext falls back to "dummy", which stores
// nothing: every request re-rendered the page on the worker and answered
// `cache-control: no-store` with a 2.6s TTFB. The regional cache keeps hits in
// the data centre's Cache API, so a page view costs one KV read at most per
// region per entry lifetime rather than one per request.
export default defineCloudflareConfig({
  incrementalCache: withRegionalCache(kvIncrementalCache, { mode: "long-lived" }),
});
