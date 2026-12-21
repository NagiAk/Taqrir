# Taqrir API

NestJS + Drizzle (MySQL). Setup, configuration and the overall design are in the [root README](../../README.md), the routes in [docs/api.md](../../docs/api.md).

Normally it runs in Docker (`docker compose up -d` from the root), which migrates the database on start. To work on it with hot reload:

```bash
docker compose stop api   # from the root
npm run start:dev
```

Useful commands here:

```bash
npx vitest run                                  # unit tests
npm run test:e2e                                # end-to-end, separate taqrir_test database
npx vitest run --config ./vitest.config.e2e.ts test/shares.e2e-spec.ts   # one file
npm run lint
npx drizzle-kit generate --name what_changed    # after editing src/db/schema.ts
npm run db:migrate
```

Code is ESM, so local imports end in `.js`. Each feature has its folder under `src/` with a controller, a service and `*.schemas.ts` (zod). Guards and decorators shared by everything are in `src/common` and `src/organizations/org.guard.ts`.
