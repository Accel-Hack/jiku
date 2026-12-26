#!/usr/bin/env bun
/**
 * Zero-dependency deterministic `.vsix` packager for `editors/vscode`.
 * Produces standard Open Packaging Conventions ZIP archives:
 * - `jiku-vscode-<version>.vsix`
 * - `jiku-vscode.vsix`
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, posix, resolve } from "node:path";
import { buildZip, type ZipEntry } from "./zip";

const root = resolve(import.meta.dir, "..");
const vscodeDir = resolve(root, "editors", "vscode");

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function collectExtensionFiles(dir: string, prefix = ""): ZipEntry[] {
  const entries: ZipEntry[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === "node_modules" || name === "test" || name.startsWith(".")) continue;
    const full = join(dir, name);
    const rel = prefix ? posix.join(prefix, name) : name;
    const st = statSync(full);
    if (st.isDirectory()) {
      entries.push(...collectExtensionFiles(full, rel));
    } else if (st.isFile()) {
      entries.push({ name: `extension/${rel}`, data: readFileSync(full) });
    }
  }
  return entries;
}

export function buildVsix(outDir: string): {
  versionedPath: string;
  stablePath: string;
  entryNames: string[];
  version: string;
} {
  const manifest = JSON.parse(readFileSync(join(vscodeDir, "package.json"), "utf8")) as {
    name: string;
    displayName: string;
    description: string;
    version: string;
    publisher: string;
    categories?: string[];
    engines?: { vscode?: string };
    repository?: { url?: string };
  };

  const contentTypesXml = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
  <Default Extension=".txt" ContentType="text/plain"/>
</Types>
`;

  const categories = (manifest.categories ?? ["Programming Languages"]).join(",");
  const engine = manifest.engines?.vscode ?? "^1.75.0";
  const repoUrl = manifest.repository?.url ?? "https://github.com/Accel-Hack/jiku.git";

  const vsixManifestXml = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(manifest.name)}" Version="${escapeXml(manifest.version)}" Publisher="${escapeXml(manifest.publisher)}"/>
    <DisplayName>${escapeXml(manifest.displayName)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(manifest.description)}</Description>
    <Tags>jiku,markdown,specification,dsl,lsp,syntax-highlighting</Tags>
    <Categories>${escapeXml(categories)}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(engine)}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="${escapeXml(repoUrl)}"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.GitHub" Value="${escapeXml(repoUrl)}"/>
    </Properties>
    <License>extension/LICENSE.txt</License>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
  </Assets>
</PackageManifest>
`;

  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", data: Buffer.from(contentTypesXml, "utf8") },
    { name: "extension.vsixmanifest", data: Buffer.from(vsixManifestXml, "utf8") },
    ...collectExtensionFiles(vscodeDir),
    { name: "extension/README.md", data: readFileSync(join(root, "editors", "README.en.md")) },
    { name: "extension/LICENSE.txt", data: readFileSync(join(root, "LICENSE")) },
  ];

  // Deduplicate keeping first occurrence and sort deterministically.
  const unique = new Map<string, ZipEntry>();
  for (const e of entries) {
    if (!unique.has(e.name)) unique.set(e.name, e);
  }
  const sorted = [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));

  mkdirSync(outDir, { recursive: true });
  const versionedPath = join(outDir, `jiku-vscode-${manifest.version}.vsix`);
  const stablePath = join(outDir, "jiku-vscode.vsix");
  const zipBuf = buildZip(sorted);
  writeFileSync(versionedPath, zipBuf);
  copyFileSync(versionedPath, stablePath);

  return {
    versionedPath,
    stablePath,
    entryNames: sorted.map((e) => e.name),
    version: manifest.version,
  };
}

if (import.meta.main) {
  let outDir = resolve(root, ".work", "release");
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--out" && args[i + 1]) {
      outDir = resolve(root, args[++i]!);
    }
  }
  const built = buildVsix(outDir);
  if (!existsSync(built.versionedPath)) {
    throw new Error(`Failed to write ${built.versionedPath}`);
  }
  const sizeKb = (statSync(built.versionedPath).size / 1024).toFixed(1);
  console.log(
    `[jiku pack:vsix] Packed ${built.versionedPath} (${sizeKb} KiB, ${built.entryNames.length} entries) + jiku-vscode.vsix (v${built.version})`,
  );
}
