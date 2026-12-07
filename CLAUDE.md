# Project notes for agents

- Design docs are in `docs/` (start with [docs/PLAN.md](docs/PLAN.md)), and terms are in [GLOSSARY.md](GLOSSARY.md).
- **Generality review:** before calling any feature done, check whether it is too specialized and whether it overlaps other features enough to merge. Follow the checklist in [docs/PLAN.md §1.1](docs/PLAN.md) and report the result.
- Code: npm workspaces. `packages/` (layout-core, core, plugin-api, shell), `plugins/` (editors, written against plugin-api only), `apps/desktop` (the host app). Run `npm test`, `npm run typecheck`, `npm run dev` (or the `desktop` config in `.claude/launch.json`, http://127.0.0.1:5173), and `npm run tauri:dev` for the native window (Rust via rustup; stop the `desktop` preview first, since both use port 5173). The shell uses Solid 2: read `node_modules/solid-js/skills/solid-2.0/SKILL.md` before editing `.tsx` files.
- Mockups are in `mockups/`; see [docs/DESIGN.md](docs/DESIGN.md) for how to render them. Prototypes are served by the `static` config in `.claude/launch.json` at http://127.0.0.1:8777.
