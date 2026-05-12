# Agent Development Guide

## Commands

- `pnpm dev` - Start all dev servers (web:3000, admin:3001)
- `pnpm build` - Build all packages and apps
- `pnpm check` - Run all checks (format, lint, types)
- `pnpm check:lint` - OxLint across all packages
- `pnpm check:types` - TypeScript type checking
- `pnpm fix` - Auto-fix format and lint issues
- `pnpm turbo run <command> --filter=<package>` - Target specific package/app
- `pnpm --filter=@plane/ui storybook` - Start Storybook on port 6006

## Local Plane (Docker + frontends) — read before debugging ports

Plane splits the product into **two dev frontends** plus the API. Missing one causes confusing failures (blank web, redirects that never load, or “connection refused” on 3001).

1. **Docker** (`docker-compose-local.yml` or your deploy stack) runs API, DB, workers, etc. It does **not** replace `pnpm dev` for the React apps.
2. **Always start both apps for local work**, unless you truly only need one:
   - Prefer **`pnpm dev`** from the repo root (Turbo runs `dev` for web and admin together).
   - If you start apps individually, you need **`pnpm --filter web dev`** (port **3000**) **and** **`pnpm --filter admin dev`** (port **3001**). Starting only `web` leaves admin down.
3. **Admin / god-mode**: the admin UI is served at **`http://localhost:3001`** with base path **`/god-mode`** (see `apps/web/.env` → `VITE_ADMIN_BASE_URL`, `VITE_ADMIN_BASE_PATH`). Use **`http://localhost:3001/god-mode/`** for instance setup.
4. **First-time instance**: until setup finishes, the API reports `is_setup_done: false`. The web app expects the admin app to be up so users can complete setup. If 3000 “looks broken” but returns HTTP 200, check **`/api/instances/`** on the API and confirm **3001** is running, then finish god-mode setup.

## Code Style

- **Imports**: Use `workspace:*` for internal packages, `catalog:` for external deps
- **TypeScript**: Strict mode enabled, all files must be typed
- **Formatting**: oxfmt, run `pnpm fix:format`
- **Linting**: OxLint with shared `.oxlintrc.json` config
- **Naming**: camelCase for variables/functions, PascalCase for components/types
- **Error Handling**: Use try-catch with proper error types, log errors appropriately
- **State Management**: MobX stores in `packages/shared-state`, reactive patterns
- **Testing**: All features require unit tests, use existing test framework per package
- **Components**: Build in `@plane/ui` with Storybook for isolated development
