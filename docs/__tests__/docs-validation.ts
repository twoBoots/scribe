import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const DOCS_DIR = resolve(process.cwd(), "docs");

export const KILL_LIST_PATTERNS: readonly RegExp[] = [
  /\bsingle pane of glass\b/i,
  /\brevolutioni[sz]e[sd]?\b/i,
  /\bsupercharge[sd]?\b/i,
  /\bseamless(?:ly)?\b/i,
  /\bflawless(?:ly)?\b/i,
  /\bgraceful(?:ly)?\b/i,
  /\bat this point in time\b/i,
  /\bin today'?s reality\b/i,
];

export const US_SPELLING_PATTERNS: readonly RegExp[] = [
  /\binitializ(?:e|ed|es|ing|ation)\b/i,
  /\boptimiz(?:e|ed|es|ing|ation)\b/i,
  /\bnormaliz(?:e|ed|es|ing|ation)\b/i,
  /\bcategoriz(?:e|ed|es|ing|ation)\b/i,
  /\bprioritiz(?:e|ed|es|ing|ation)\b/i,
  /\bcustomiz(?:e|ed|es|ing|ation)\b/i,
  /\bbehavio(?:r|rs)\b/i,
];

export function listMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "__tests__" || entry.name === "node_modules") {
      continue;
    }
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listMarkdownFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

export function stripFencedCodeAndInlineCode(markdown: string): string {
  const withoutFenced = markdown.replace(/```[\s\S]*?```/g, "");
  return withoutFenced.replace(/`[^`\n]+`/g, "");
}

export function findEmDashes(content: string): number[] {
  const lines = content.split("\n");
  const badLines: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i]?.includes("\u2014")) {
      badLines.push(i + 1);
    }
  }
  return badLines;
}

export function findKillListMatches(markdown: string): string[] {
  const prose = stripFencedCodeAndInlineCode(markdown);
  const matches: string[] = [];
  for (const pattern of KILL_LIST_PATTERNS) {
    const match = prose.match(pattern);
    if (match) {
      matches.push(match[0]);
    }
  }
  return matches;
}

export function findUsSpellingMatches(markdown: string): string[] {
  const prose = stripFencedCodeAndInlineCode(markdown);
  const matches: string[] = [];
  for (const pattern of US_SPELLING_PATTERNS) {
    const match = prose.match(pattern);
    if (match) {
      matches.push(match[0]);
    }
  }
  return matches;
}

export function extractMarkdownLinks(markdown: string): string[] {
  const prose = stripFencedCodeAndInlineCode(markdown);
  const links: string[] = [];
  const regex = /(?<!!)\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match = regex.exec(prose);
  while (match !== null) {
    const target = match[1];
    if (target) {
      links.push(target);
    }
    match = regex.exec(prose);
  }
  return links;
}

export function resolveInternalDocTarget(
  filePath: string,
  linkTarget: string,
  docsRoot: string = DOCS_DIR,
): boolean {
  if (
    linkTarget.startsWith("http://") ||
    linkTarget.startsWith("https://") ||
    linkTarget.startsWith("mailto:") ||
    linkTarget.startsWith("#")
  ) {
    return true;
  }

  const cleanTarget = linkTarget.split("#")[0]?.split("?")[0] ?? "";
  if (!cleanTarget) {
    return true;
  }

  const baseDir = cleanTarget.startsWith("/") ? docsRoot : dirname(filePath);
  const normalized = cleanTarget.startsWith("/") ? cleanTarget.slice(1) : cleanTarget;

  if (normalized === "") {
    return existsSync(join(docsRoot, "index.md"));
  }

  const candidates = normalized.endsWith(".md")
    ? [resolve(baseDir, normalized)]
    : [
        resolve(baseDir, `${normalized}.md`),
        resolve(baseDir, normalized, "index.md"),
        resolve(baseDir, normalized),
      ];

  return candidates.some((candidate) => existsSync(candidate));
}

export function readDocFile(relativePath: string, docsRoot: string = DOCS_DIR): string {
  return readFileSync(join(docsRoot, relativePath), "utf8");
}
