import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import { withRegionalCache } from "@opennextjs/cloudflare/overrides/incremental-cache/regional-cache";

// The cache used to live in Workers KV, whose free tier allows 1,000 writes a
// day while every ISR re-render is one write: with 84 sections and a few hundred
// new books a day the account crossed the cap and Cloudflare answered 429.
// R2 allows a million writes a month, so the page windows are no longer a budget.
// The regional cache keeps hits in the data centre's Cache API, so a page view
// costs at most one R2 read per region per entry lifetime rather than one each.
export default defineCloudflareConfig({
  incrementalCache: withRegionalCache(r2IncrementalCache, {
    mode: "long-lived",
    // Long-lived mode otherwise re-reads the store on every cache hit to keep
    // the regional copy fresh, which turned one page view into one R2 read.
    shouldLazilyUpdateOnCacheHit: false,
  }),
});
