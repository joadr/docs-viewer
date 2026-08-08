#!/usr/bin/env bun
import { watch } from 'node:fs';

import { serveDocs } from './index';
import { buildSite } from './site';

type ParsedArgs = {
  openapi?: string;
  asyncapi?: string;
  outputDir?: string;
  port?: number;
  watch?: boolean;
  buildOnly?: boolean;
  help?: boolean;
};

function usage(): string {
  return `Usage:
  bunx docs-viewer --openapi <selector> [--asyncapi <selector>] [--output-dir <dir>] [--port <port>] [--watch] [--build-only]
  bunx docs-viewer --asyncapi <selector> [--openapi <selector>] [--output-dir <dir>] [--port <port>] [--watch] [--build-only]
  bunx docs-viewer <openapi selector> <asyncapi selector> [--output-dir <dir>] [--port <port>] [--watch] [--build-only]
`;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {};
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      parsed.help = true;
      continue;
    }

    if (arg === '--watch') {
      parsed.watch = true;
      continue;
    }

    if (arg === '--build-only') {
      parsed.buildOnly = true;
      continue;
    }

    if (arg === '--openapi') {
      parsed.openapi = argv[++i];
      if (!parsed.openapi) {
        throw new Error('--openapi requires a selector.');
      }
      continue;
    }

    if (arg === '--asyncapi') {
      parsed.asyncapi = argv[++i];
      if (!parsed.asyncapi) {
        throw new Error('--asyncapi requires a selector.');
      }
      continue;
    }

    if (arg === '--output-dir') {
      parsed.outputDir = argv[++i];
      if (!parsed.outputDir) {
        throw new Error('--output-dir requires a directory.');
      }
      continue;
    }

    if (arg === '--port') {
      const value = argv[++i];
      if (!value) {
        throw new Error('--port requires a number.');
      }

      const port = Number(value);
      if (!Number.isInteger(port) || port <= 0) {
        throw new Error('--port requires a positive integer.');
      }

      parsed.port = port;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    positionals.push(arg);
  }

  if (positionals.length > 2) {
    throw new Error('Expected at most two positional selectors.');
  }

  if (positionals.length === 2) {
    if (parsed.openapi || parsed.asyncapi) {
      throw new Error('Use either two positional selectors or explicit flags, not both.');
    }

    parsed.openapi = positionals[0];
    parsed.asyncapi = positionals[1];
  } else if (positionals.length === 1) {
    if (parsed.openapi && parsed.asyncapi) {
      throw new Error('A single selector cannot fill both --openapi and --asyncapi.');
    }

    if (!parsed.openapi && !parsed.asyncapi) {
      throw new Error('A single selector must be paired with --openapi or --asyncapi.');
    }

    if (parsed.openapi) {
      parsed.openapi = positionals[0];
    } else {
      parsed.asyncapi = positionals[0];
    }
  }

  return parsed;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help || (!args.openapi && !args.asyncapi)) {
    console.log(usage());
    process.exit(args.help ? 0 : 1);
  }

  const site = await buildSite({
    openapi: args.openapi,
    asyncapi: args.asyncapi,
    outputDir: args.outputDir,
  });

  if (args.buildOnly) return;

  serveDocs({ rootDir: site.outputDir, cwd: site.cwd, port: args.port });

  if (!args.watch) return;

  const rebuild = async () => {
    try {
      await buildSite({
        openapi: args.openapi,
        asyncapi: args.asyncapi,
        outputDir: site.outputDir,
      });
    } catch (error) {
      console.error(error);
    }
  };

  let timeout: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => {
      void rebuild();
    }, 150);
  };

  for (const root of site.watchRoots) {
    watch(root, { recursive: true }, schedule);
  }
}

await main();
