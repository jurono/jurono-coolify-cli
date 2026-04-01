# @jurono/coolify-cli

Reusable Coolify CLI that can be shared across Jurono projects.

## Install

```bash
npm install -D @jurono/coolify-cli
# or
pnpm add -D @jurono/coolify-cli
```

## Usage

```bash
npx jurono-coolify --help
npx jurono-coolify resources
npx jurono-coolify deploy --tag lawyer-dashboard-prod --force
```

Global options:

- `-p, --profile <name>`: profile from local config
- `--url <url>`: override Coolify URL
- `--token <token>`: override token directly
- `--token-env <name>`: pick a custom env var for token
- `--json`: force JSON output

## Project config (recommended)

Create config once per project:

```bash
npx jurono-coolify init-config
```

Generated `.coolifyrc.json` example:

```json
{
  "defaultProfile": "default",
  "profiles": {
    "default": {
      "url": "https://coolify.example.com",
      "tokenEnv": "COOLIFY_TOKEN"
    },
    "staging": {
      "url": "https://coolify-staging.example.com",
      "tokenEnv": "COOLIFY_STAGING_TOKEN"
    }
  }
}
```

You can also store the same object in `package.json` under `coolify`.

## Credential resolution order

1. CLI flags (`--url`, `--token`, `--token-env`)
2. Environment (`COOLIFY_URL`, `COOLIFY_TOKEN`, or value from `--token-env`)
3. Profile config from `.coolifyrc.json` / `coolify.config.json` / `package.json#coolify`

## Commands

- `health`
- `resources [--query <term>]`
- `app <uuid>`
- `logs <uuid> [--lines 200]`
- `deployments <uuid> [--take 10]`
- `deployment <uuid>`
- `deploy [--uuid <resourceUuid> | --tag <resourceTag>] [--pr <number>] [--force]`
- `init-config`

## Publish privately

Package is configured for private scoped publish (`publishConfig.access = "restricted"`).

