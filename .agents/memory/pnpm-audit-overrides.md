---
name: pnpm security overrides
description: Apply patched versions without breaking parent compatibility or leaving the lockfile stale.
---

When applying broad pnpm audit overrides, do not trust open-ended `>=fixedVersion` targets to preserve compatibility: they can resolve a new major version or API that the framework or plugin does not support. Keep security-fixed versions and adapt consumers when necessary instead of downgrading to a vulnerable release. For Metro's `image-size` dependency, pass file bytes because patched `image-size` no longer accepts a path string.

Avoid overlapping override ranges for the same package. Different pnpm versions or build environments can choose different matching rules, making the frozen lockfile appear inconsistent with the workspace manifest even when the resolved package versions look valid. Consolidate overlapping ranges into a single selector with the strongest safe minimum version.

If changing an override leaves vulnerable transitive versions in the lockfile, `pnpm install` may report that the lockfile is already current without re-resolving them. Use `pnpm update -r <affected-package> --latest` after adding narrowly scoped overrides. If `minimumReleaseAge` blocks a just-released security fix, exclude only the exact patched package versions, not the whole package.

**Why:** An automated override selected Babel 8 for an Expo project that expects Babel 7, another crossed brace-expansion major versions, and the patched `image-size` API broke Metro bundling when it received a file path string. A recent security fix also remained unresolved until the affected transitive packages were explicitly re-resolved. EAS also rejected a frozen install where overlapping `electron` and `sharp` overrides resolved differently from the lockfile.

**How to apply:** Review generated `pnpm-workspace.yaml` overrides for major-version and API changes, scope child overrides to their parent when needed, remove overlapping selectors, re-resolve affected lockfile packages, then run typecheck and production builds. Patch consumers when secure API changes are incompatible.
