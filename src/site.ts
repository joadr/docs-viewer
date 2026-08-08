import { copyFile, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";

import { buildDocs, serveDocs, type DocKind, type DocSpec } from "./index";

export type SiteOptions = {
  cwd?: string;
  openapi?: string;
  asyncapi?: string;
  outputDir?: string;
};

export type BuiltSite = {
  cwd: string;
  outputDir: string;
  watchRoots: string[];
};

type BuiltDoc = {
  kind: DocKind;
  source: string;
  relativePath: string;
  htmlOutput: string;
  title: string;
  href: string;
};

const indexTemplatePath = new URL("../templates/index.html", import.meta.url);

function isYamlFile(filePath: string): boolean {
  return ['.yaml', '.yml'].includes(extname(filePath).toLowerCase());
}

function hasGlobMagic(selector: string): boolean {
  return /[*?{[]/.test(selector);
}

function normalizePath(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

async function listYamlFiles(rootDir: string): Promise<string[]> {
  const entries = await readdir(rootDir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    const entryPath = resolve(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listYamlFiles(entryPath)));
      continue;
    }

    if (entry.isFile() && isYamlFile(entryPath)) {
      results.push(entryPath);
    }
  }

  return results;
}

async function resolveSelector(selector: string, cwd: string): Promise<string[]> {
  const absSelector = isAbsolute(selector) ? selector : resolve(cwd, selector);

  if (!hasGlobMagic(selector)) {
    try {
      const info = await stat(absSelector);
      if (info.isFile()) {
        return isYamlFile(absSelector) ? [absSelector] : [];
      }

      if (info.isDirectory()) {
        return (await listYamlFiles(absSelector)).sort();
      }
    } catch {
      return [];
    }
  }

  const glob = new Bun.Glob(normalizePath(selector));
  return Array.from(glob.scanSync({ cwd, absolute: true }))
    .filter(isYamlFile)
    .sort();
}

async function resolveSelectorRoot(selector: string, cwd: string): Promise<string> {
  const absSelector = isAbsolute(selector) ? selector : resolve(cwd, selector);

  if (!hasGlobMagic(selector)) {
    try {
      const info = await stat(absSelector);
      return info.isDirectory() ? absSelector : dirname(absSelector);
    } catch {
      return dirname(absSelector);
    }
  }

  const normalized = normalizePath(selector);
  const magicIndex = normalized.search(/[*?{[]/);
  const prefix = normalized.slice(0, magicIndex);
  const root = prefix.endsWith("/") ? prefix.slice(0, -1) : dirname(prefix);

  return resolve(cwd, root || ".");
}

async function resolveDocuments(selector: string | undefined, kind: DocKind, cwd: string): Promise<BuiltDoc[]> {
  if (!selector) return [];

  const root = await resolveSelectorRoot(selector, cwd);
  const files = Array.from(new Set((await resolveSelector(selector, cwd)).filter(isYamlFile)));

  return files.map((source) => {
    const rel = normalizePath(relative(root, source)).replace(/^\.\//, '');
    const relativePath = normalizePath(join(kind, rel));
    const htmlOutput = resolve(cwd, relativePath.replace(/\.ya?ml$/i, '.html'));
    const href = normalizePath(relative(cwd, htmlOutput));
    const title = rel.replace(/\.ya?ml$/i, '').replace(/[\/]/g, ' / ');

    return {
      kind,
      source,
      relativePath,
      htmlOutput,
      href,
      title,
    };
  });
}

async function prepareOutputDir(cwd: string, outputDir?: string): Promise<string> {
  if (outputDir) {
    const abs = resolve(cwd, outputDir);
    await mkdir(abs, { recursive: true });
    return abs;
  }

  const abs = resolve(tmpdir(), "docs-viewer", basename(cwd));
  await mkdir(abs, { recursive: true });
  return abs;
}

async function copySourcesAndBuildSpecs(docs: BuiltDoc[], cwd: string, outputDir: string): Promise<DocSpec[]> {
  const specs: DocSpec[] = [];

  for (const doc of docs) {
    const copiedSource = resolve(outputDir, doc.relativePath);
    if (doc.kind === "asyncapi") {
      await mkdir(dirname(copiedSource), { recursive: true });
      await copyFile(doc.source, copiedSource);
    }
    const htmlOutput = resolve(outputDir, doc.relativePath.replace(/\.ya?ml$/i, ".html"));

    specs.push({
      kind: doc.kind,
      source: doc.kind === "asyncapi" ? copiedSource : doc.source,
      output: htmlOutput,
      title: doc.title,
    });
  }

  return specs;
}

async function writeIndex(outputDir: string, docs: BuiltDoc[]): Promise<void> {
  const template = await readFile(indexTemplatePath, "utf8");
  const sections = ["openapi", "asyncapi"]
    .map((kind) => {
      const items = docs.filter((doc) => doc.kind === kind);
      if (items.length === 0) return '';

      return `
      <section>
         <h2>${kind === "openapi" ? "OpenAPI" : "AsyncAPI"}</h2>
        <ul>
          ${items
            .map(
              (doc) => `
            <li>
              <div><a href="${doc.href}">${doc.title}</a></div>
              <div class="meta">${doc.source}</div>
            </li>`,
            )
            .join('')}
        </ul>
      </section>`;
    })
    .join('');

  await writeFile(
    resolve(outputDir, 'index.html'),
    template
       .replaceAll("{{TITLE}}", "Docs Viewer")
       .replaceAll("{{SECTIONS}}", sections || "<p>No docs found.</p>"),
  );
}

export async function buildSite(options: SiteOptions): Promise<BuiltSite> {
  const cwd = resolve(options.cwd ?? process.cwd());
  const outputDir = await prepareOutputDir(cwd, options.outputDir);
  const openapiDocs = await resolveDocuments(options.openapi, 'openapi', cwd);
  const asyncapiDocs = await resolveDocuments(options.asyncapi, 'asyncapi', cwd);
  const docs = [...openapiDocs, ...asyncapiDocs];

  if (docs.length === 0) {
    throw new Error('No docs resolved from the provided selectors.');
  }

  const specs = await copySourcesAndBuildSpecs(docs, cwd, outputDir);
  await buildDocs(specs, { cwd: outputDir });
  await writeIndex(outputDir, docs);

  return {
    cwd,
    outputDir,
    watchRoots: Array.from(
      new Set(
        await Promise.all([
          ...(options.openapi ? [resolveSelectorRoot(options.openapi, cwd)] : []),
          ...(options.asyncapi ? [resolveSelectorRoot(options.asyncapi, cwd)] : []),
        ]),
      ),
    ),
  };
}

export async function serveBuiltSite(options: SiteOptions & { port?: number }): Promise<void> {
  const site = await buildSite(options);
  serveDocs({ rootDir: site.outputDir, cwd: site.cwd, port: options.port });
}
