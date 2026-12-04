# Contributing to Cairn

Thanks for your interest in Cairn. Bug reports, fixes, translations and ideas are all welcome.

## Before you start

- **Bigger changes: open an issue first.** New features, changes to the workflow or the MCP tools, and anything touching auth are easier to agree on before you write the code.
- **Small fixes** (typos, obvious bugs, docs) can go straight to a pull request.
- **Security issues:** do not open a public issue. See [SECURITY.md](SECURITY.md).

## Making a change

1. Fork the repo and create a branch from `dev`.
2. Set up the dev environment: see [docs/development.md](docs/development.md).
3. Make your change. Keep it small and focused: one topic per pull request.
4. Run the checks from the repo root:

   ```bash
   npm run check   # server typecheck + server tests + client build
   ```

   There is no hosted CI, so this is the gate. Pull requests that do not pass it cannot be merged.
5. Open a pull request against `dev` and describe what changed and why.

## Guidelines

- **English** in code, comments, commit messages and docs.
- **Keep the dictionaries in sync.** Every UI string lives in `client/src/i18n/en/` and must exist in every other language (`client/src/i18n/hu/`). If you cannot translate a string, say so in the pull request and someone can help.
- **Keep the vocabularies in sync** between `server/src/domain.ts` and `client/src/types.ts`.
- **Mutations go through `server/src/service.ts`**, so the activity log stays complete for both the REST API and MCP.
- Add or update tests in `server/test/` when you change server behavior.
- Update the docs when you change behavior users or agents rely on.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
