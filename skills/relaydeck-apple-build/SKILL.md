---
name: relaydeck-apple-build
description: "Use when working on Swift, SwiftUI, iOS or macOS apps, Xcode projects, simulator testing, native build errors, and native UI verification."
---

# Relaydeck Apple Build

Use XcodeBuildMCP or the existing xcodebuild / swift CLI. The skill-carried MCP is available for local build discovery, simulator build/run/test and UI verification.

1. Inspect the project, schemes, target platform and existing instructions before choosing a build. Prefer the project's normal command and configuration.
2. Keep session defaults focused on the current project. Use a simulator for app interaction, not a user's physical device unless specifically authorized.
3. Build, test, launch, and inspect runtime logs or screenshots as appropriate. Report the actual build/test result and the checked device/runtime.
4. Do not change signing credentials, entitlements, provisioning, team settings, publish an app, or erase a simulator without authorization. Preserve existing build settings.

For UI work, verify the real app in the simulator or on a local macOS run. For Swift Package Manager projects use the existing swift build/test workflow.
