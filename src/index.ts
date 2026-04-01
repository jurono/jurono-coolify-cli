import { Command } from "commander";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

type CoolifyProfile = {
  url?: string;
  token?: string;
  tokenEnv?: string;
};

type CoolifyConfig = {
  defaultProfile?: string;
  profiles?: Record<string, CoolifyProfile>;
};

type ResolvedCredentials = {
  url: string;
  token: string;
};

type GlobalOptions = {
  profile?: string;
  url?: string;
  token?: string;
  tokenEnv?: string;
  json?: boolean;
};

const CONFIG_FILENAMES = [".coolifyrc.json", "coolify.config.json"];

function readLocalConfig(cwd: string): CoolifyConfig {
  for (const filename of CONFIG_FILENAMES) {
    const fullPath = join(cwd, filename);
    if (!existsSync(fullPath)) {
      continue;
    }

    const content = readFileSync(fullPath, "utf8");
    return JSON.parse(content) as CoolifyConfig;
  }

  const packageJsonPath = join(cwd, "package.json");
  if (existsSync(packageJsonPath)) {
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      coolify?: CoolifyConfig;
    };
    if (packageJson.coolify) {
      return packageJson.coolify;
    }
  }

  return {};
}

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required value: ${name}`);
  }
  return value;
}

function resolveCredentials(options: GlobalOptions, cwd: string): ResolvedCredentials {
  const config = readLocalConfig(cwd);
  const profileName = options.profile ?? config.defaultProfile ?? "default";
  const profile = config.profiles?.[profileName] ?? {};

  const resolvedUrl = options.url ?? process.env.COOLIFY_URL ?? profile.url;

  const tokenEnvName = options.tokenEnv ?? profile.tokenEnv ?? "COOLIFY_TOKEN";
  const tokenFromDynamicEnv = process.env[tokenEnvName];
  const resolvedToken = options.token ?? process.env.COOLIFY_TOKEN ?? tokenFromDynamicEnv ?? profile.token;

  return {
    url: required("COOLIFY_URL", resolvedUrl)?.replace(/\/$/, ""),
    token: required("COOLIFY_TOKEN", resolvedToken)
  };
}

async function request(credentials: ResolvedCredentials, path: string): Promise<unknown> {
  const response = await fetch(`${credentials.url}${path}`, {
    headers: {
      Authorization: `Bearer ${credentials.token}`
    }
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Coolify API error ${response.status} ${response.statusText}\n${body}`);
  }

  return response.json();
}

function logOutput(value: unknown, asJson = false): void {
  if (asJson) {
    console.log(JSON.stringify(value, null, 2));
    return;
  }

  if (Array.isArray(value)) {
    console.table(value);
    return;
  }

  console.log(JSON.stringify(value, null, 2));
}

function normalizeResource(resource: any) {
  return {
    uuid: resource.uuid,
    name: resource.name,
    status: resource.status,
    repository: resource.git_repository,
    branch: resource.git_branch,
    type: resource.build_pack === "dockercompose" ? "docker-compose" : resource.build_pack
  };
}

function parseBoolean(input: string | undefined): boolean {
  return input === "true" || input === "1";
}

async function withCredentials<T>(
  options: GlobalOptions,
  fn: (credentials: ResolvedCredentials) => Promise<T>
): Promise<T> {
  const cwd = process.cwd();
  const credentials = resolveCredentials(options, cwd);
  return fn(credentials);
}

function addGlobalOptions(program: Command): void {
  program
    .option("-p, --profile <name>", "Config profile to use")
    .option("--url <url>", "Coolify base URL")
    .option("--token <token>", "Coolify API token")
    .option("--token-env <name>", "Environment variable that stores the token")
    .option("--json", "Print raw JSON output", false);
}

function getGlobalOptions(command: Command): GlobalOptions {
  const local = command.opts<GlobalOptions>();
  const parent = command.parent?.opts<GlobalOptions>() ?? {};
  return {
    profile: local.profile ?? parent.profile,
    url: local.url ?? parent.url,
    token: local.token ?? parent.token,
    tokenEnv: local.tokenEnv ?? parent.tokenEnv,
    json: local.json ?? parent.json
  };
}

function initConfigFile(cwd: string): string {
  const filePath = join(cwd, ".coolifyrc.json");

  if (existsSync(filePath)) {
    return filePath;
  }

  const template: CoolifyConfig = {
    defaultProfile: "default",
    profiles: {
      default: {
        url: "https://coolify.example.com",
        tokenEnv: "COOLIFY_TOKEN"
      },
      staging: {
        url: "https://coolify-staging.example.com",
        tokenEnv: "COOLIFY_STAGING_TOKEN"
      }
    }
  };

  writeFileSync(filePath, `${JSON.stringify(template, null, 2)}\n`, "utf8");
  return filePath;
}

async function main() {
  const program = new Command();
  program
    .name("jurono-coolify")
    .description("Reusable Coolify CLI for deployment and diagnostics")
    .version("0.1.0");

  addGlobalOptions(program);

  program
    .command("init-config")
    .description("Create a starter .coolifyrc.json in the current project")
    .action(() => {
      const path = initConfigFile(process.cwd());
      console.log(`Created config: ${path}`);
    });

  program
    .command("health")
    .description("Validate API connectivity with current credentials")
    .action(async function () {
      const options = getGlobalOptions(this);
      await withCredentials(options, async (credentials) => {
        await request(credentials, "/api/v1/resources");
        console.log("Coolify API connection OK");
      });
    });

  program
    .command("resources")
    .description("List resources")
    .option("-q, --query <term>", "Filter by uuid/name/repo/fqdn")
    .action(async function () {
      const options = getGlobalOptions(this);
      const query = (this.opts<{ query?: string }>().query ?? "").toLowerCase();

      await withCredentials(options, async (credentials) => {
        const resources = (await request(credentials, "/api/v1/resources")) as any[];
        const filtered = query
          ? resources.filter((resource) =>
              [resource.uuid, resource.name, resource.git_repository, resource.fqdn]
                .filter(Boolean)
                .some((field) => String(field).toLowerCase().includes(query))
            )
          : resources;

        logOutput(filtered.map(normalizeResource), options.json);
      });
    });

  program
    .command("app")
    .description("Get application details")
    .argument("<uuid>", "Application UUID")
    .action(async function (uuid: string) {
      const options = getGlobalOptions(this);
      await withCredentials(options, async (credentials) => {
        const result = await request(credentials, `/api/v1/applications/${uuid}`);
        logOutput(result, true);
      });
    });

  program
    .command("logs")
    .description("Get application logs")
    .argument("<uuid>", "Application UUID")
    .option("--lines <count>", "Number of lines", "200")
    .action(async function (uuid: string) {
      const options = getGlobalOptions(this);
      const lines = this.opts<{ lines: string }>().lines;

      await withCredentials(options, async (credentials) => {
        const result = await request(
          credentials,
          `/api/v1/applications/${uuid}/logs?lines=${encodeURIComponent(lines)}`
        );
        logOutput(result, true);
      });
    });

  program
    .command("deployments")
    .description("List deployments for an app")
    .argument("<uuid>", "Application UUID")
    .option("--take <count>", "How many deployments to return", "10")
    .action(async function (uuid: string) {
      const options = getGlobalOptions(this);
      const take = this.opts<{ take: string }>().take;

      await withCredentials(options, async (credentials) => {
        const result = (await request(
          credentials,
          `/api/v1/deployments/applications/${uuid}?take=${encodeURIComponent(take)}`
        )) as any[];

        const normalized = result.map((deployment) => ({
          uuid: deployment.uuid,
          status: deployment.status,
          commit: deployment.commit ?? deployment.commit_hash,
          createdAt: deployment.created_at,
          finishedAt: deployment.updated_at
        }));

        logOutput(normalized, options.json);
      });
    });

  program
    .command("deployment")
    .description("Get deployment details")
    .argument("<uuid>", "Deployment UUID")
    .action(async function (uuid: string) {
      const options = getGlobalOptions(this);
      await withCredentials(options, async (credentials) => {
        const result = await request(credentials, `/api/v1/deployments/${uuid}`);
        logOutput(result, true);
      });
    });

  program
    .command("deploy")
    .description("Trigger a deployment")
    .option("--uuid <resourceUuid>", "Resource UUID")
    .option("--tag <resourceTag>", "Resource tag")
    .option("--pr <number>", "PR number")
    .option("--force", "Force deployment", false)
    .action(async function () {
      const options = getGlobalOptions(this);
      const deployOptions = this.opts<{
        uuid?: string;
        tag?: string;
        pr?: string;
        force?: boolean;
      }>();

      if (!deployOptions.uuid && !deployOptions.tag) {
        throw new Error("deploy requires --uuid <resourceUuid> or --tag <resourceTag>");
      }

      if (deployOptions.pr && deployOptions.tag) {
        throw new Error("Cannot combine --pr with --tag");
      }

      await withCredentials(options, async (credentials) => {
        const params = new URLSearchParams();
        if (deployOptions.uuid) params.set("uuid", deployOptions.uuid);
        if (deployOptions.tag) params.set("tag", deployOptions.tag);
        if (deployOptions.pr) params.set("pr", deployOptions.pr);
        if (deployOptions.force || parseBoolean(String(deployOptions.force))) {
          params.set("force", "true");
        }

        const result = await request(credentials, `/api/v1/deploy?${params.toString()}`);
        logOutput(result, true);
      });
    });

  await program.parseAsync(process.argv);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
