---
name: relaydeck-browser-performance
description: "Use for browser performance, rendering regressions, slow web pages, network waterfall, console errors, memory leaks, Core Web Vitals, and profiling frontend UX."
---

# Relaydeck Browser Performance

Use the skill-carried Chrome DevTools MCP for local or explicitly approved URLs. It runs an isolated headless Chrome instance without usage telemetry or CrUX URL lookups.

1. Define a specific symptom, environment, representative page and baseline. Capture timings, network requests, console errors and a performance trace only as needed.
2. Inspect the expensive requests or long tasks before proposing an optimization. Avoid premature complexity. Redact account data and sensitive headers from evidence.
3. Apply a scoped fix. Reproduce the same workload and compare measurements under comparable conditions, reporting variation rather than inventing a speedup.
4. Confirm functionality and responsive behavior using the regular QA flow. Close the temporary browser afterward.

Do not use a signed-in personal browser, remote debugger, or production account automatically. Avoid sending confidential URLs to outside performance services.
