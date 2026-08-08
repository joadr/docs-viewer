import { copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export type DocKind = "openapi" | "asyncapi";

export type DocSpec = {
  kind: DocKind;
  source: string;
  output: string;
  title: string;
};

export type BuildDocsOptions = {
  cwd?: string;
  templatePath?: string;
  redoclyBinary?: string;
};

export type ServeDocsOptions = {
  rootDir: string;
  cwd?: string;
  port?: number;
};

const defaultTemplateUrl = new URL(
  "../templates/asyncapi.html",
  import.meta.url,
);

function toPosixPath(filePath: string): string {
  return filePath.split(sep).join("/");
}

function contentType(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".yaml":
    case ".yml":
      return "text/yaml; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    default:
      return "application/octet-stream";
  }
}

async function buildOpenApiDoc(
  spec: DocSpec,
  cwd: string,
  redoclyBinary = "bunx",
): Promise<void> {
  const proc = Bun.spawn(
    [
      redoclyBinary,
      "@redocly/cli",
      "build-docs",
      resolve(cwd, spec.source),
      "-o",
      resolve(cwd, spec.output),
    ],
    {
      cwd,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    },
  );

  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    throw new Error(`Failed to build OpenAPI docs for ${spec.source}`);
  }
}

async function buildAsyncApiDoc(
  spec: DocSpec,
  cwd: string,
  templatePath = defaultTemplateUrl,
): Promise<void> {
  const template = await readFile(templatePath, "utf8");
  const templateDir = dirname(
    templatePath instanceof URL ? fileURLToPath(templatePath) : templatePath,
  );
  const outputPath = resolve(cwd, spec.output);
  const yamlPath = toPosixPath(
    relative(dirname(outputPath), resolve(cwd, spec.source)),
  );

  const html = template
    .replaceAll("{{TITLE}}", spec.title)
    .replaceAll("{{YAML_PATH}}", `./${yamlPath}`);

  await writeFile(outputPath, html);

  for (const asset of ["asyncapi.themes.css", "asyncapi.theme.js"]) {
    await copyFile(resolve(templateDir, asset), resolve(dirname(outputPath), asset));
  }
}

export async function buildDocs(
  specs: DocSpec[],
  options: BuildDocsOptions = {},
): Promise<void> {
  const cwd = resolve(options.cwd ?? process.cwd());

  for (const spec of specs) {
    console.log(`[docs-viewer] building ${spec.kind}: ${spec.source}`);

    if (spec.kind === "openapi") {
      await buildOpenApiDoc(spec, cwd, options.redoclyBinary);
      continue;
    }

    await buildAsyncApiDoc(
      spec,
      cwd,
      options.templatePath ? resolve(cwd, options.templatePath) : undefined,
    );
  }
}

export function serveDocs(options: ServeDocsOptions): void {
  const cwd = resolve(options.cwd ?? process.cwd());
  const rootDir = resolve(cwd, options.rootDir);
  const port = options.port ?? Number(process.env.PORT ?? "4173");

  Bun.serve({
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
      const filePath = resolve(rootDir, `.${pathname}`);

      if (!filePath.startsWith(rootDir)) {
        return new Response("Not found", { status: 404 });
      }

      const file = Bun.file(filePath);
      if (!(await file.exists())) {
        return new Response("Not found", { status: 404 });
      }

      return new Response(file, {
        headers: {
          "content-type": contentType(filePath),
        },
      });
    },
  });

  console.log(`Docs server running on http://localhost:${port}`);
}
