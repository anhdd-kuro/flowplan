## This is a fork with its own layout

A fork of `yannicschuller/flowplan` whose sources moved from `lib/` and `components/` into modules with import layers: `docs/architecture/modules.md`. Words for this work: `GLOSSARY.md`. Plan and status: `docs/refactor-plan.md`.

- Code goes in `modules/<m>/`, React components and their style sheets in `modules/<m>/ui/`. `lib/` and `components/` stay empty; a file there fails `pnpm test`.
- `pnpm test` runs the boundary check (`tests/module-boundaries.test.ts`). A new violation is fixed, not added to `scripts/modules/boundaries-baseline.json`; an intended one is justified in the commit message. Outside an upstream sync the baseline should only shrink (`node scripts/modules/boundaries.mjs --write-baseline`).
- Moving or re-implementing upstream code records it in the same commit, so the next sync can find it:
  - whole file to another module → `.claude/skills/sync-upstream/modules.json`
  - exports cut into another file → `.claude/skills/sync-upstream/redirects.json`
  - declarations re-implemented → `.claude/skills/sync-upstream/rewrites.json`
- Bringing in upstream changes: the `sync-upstream` skill (`.claude/skills/sync-upstream/SKILL.md`).
- Package manager: pnpm. `package-lock.json` stays deleted.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
