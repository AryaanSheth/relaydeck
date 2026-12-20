---
name: relaydeck-browser-qa
description: "Use for interactive validation of web apps, local development servers, responsive UI, checkout or auth fixtures, browser regression reproduction and Playwright automation."
---

# Relaydeck Browser Qa

Use the skill-carried Microsoft Playwright MCP when a real browser session improves verification. It launches an isolated headless Chrome profile; never attach your own or the user's existing signed-in browser for routine QA.

1. Start the project's documented development server or use an explicitly authorized test environment. Verify its ready state before navigating.
2. Prefer accessible roles, labels and stable selectors; wait for observable states instead of fixed sleeps. Check the happy path, failure states, keyboard navigation and relevant mobile layouts.
3. Use browser console and network evidence to investigate a failure. Save screenshots only when useful and only in an authorized project location.
4. Turn reproducible regressions into the project's existing automated test suite. Use the existing Playwright dependency if present instead of changing production dependencies unnecessarily.
5. Close the scratch browser when done. Do not enter real credentials, upload private files, submit real purchases, or make live account changes without explicit authorization.

Use OMO's native visual-qa skill for final visual review, and relaydeck-browser-performance for detailed performance traces.
