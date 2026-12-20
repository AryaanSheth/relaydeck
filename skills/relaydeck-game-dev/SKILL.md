---
name: relaydeck-game-dev
description: "Use for Godot and GDScript games, Blender modeling and asset pipelines, gameplay, shader/UI development, controller feel and performance benchmarking."
---

# Relaydeck Game Dev

Detect the actual engine version and project first. Check for Godot and Blender on PATH. On macOS, also check installed app bundles.

1. Read project instructions, existing input mappings and scenes/resources. Keep game assets and gameplay style cohesive and preserve intentional user controls.
2. Use Godot headless validation and the project's test/benchmark commands where available. Run the real scene for gameplay, frame-rate and visual QA when permitted.
3. Use Blender's background mode with a bounded local Python script only when asset work benefits from it. Operate on copies or explicitly selected project assets and verify import/export scale, pivots, materials and animations.
4. Compare gameplay and performance before and after. Keep physics and camera changes testable; do not claim an FPS increase without measurements.
5. Never overwrite original project assets, download unlicensed content, or silently change export targets. Leave useful handoff notes with the next concrete test.
