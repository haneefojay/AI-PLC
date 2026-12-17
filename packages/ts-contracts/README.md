# @aiplc/ts-contracts

TypeScript types generated from the API's OpenAPI document (`apps/api/openapi.json`), consumed by
`apps/web` through `openapi-fetch`.

```sh
pnpm --filter @aiplc/ts-contracts generate   # after `make openapi`
pnpm --filter @aiplc/ts-contracts check      # CI: fails if src/openapi.d.ts is stale
```

`src/openapi.d.ts` is generated and committed; never edit it by hand. Import from the package root
(`@aiplc/ts-contracts`), which re-exports the generated types and names the shared ones.
