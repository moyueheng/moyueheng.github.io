import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import DOMPurify from 'dompurify';

// In headless Bun/Node (no window), dompurify exports an uninitialized factory.
// Provide minimal no-op hooks so mermaid.parse() can validate syntax without a browser DOM.
const purify = DOMPurify as unknown as Record<string, unknown>;
if (typeof purify.addHook !== 'function') {
  purify.addHook = () => {};
}
if (typeof purify.sanitize !== 'function') {
  purify.sanitize = (input: string) => input;
}

const { default: mermaid } = await import('mermaid');

const ROOT = path.resolve(import.meta.dirname, '..');
const CONTENT_DIR = path.join(ROOT, 'src', 'content');
const BLOG_DIR = path.join(CONTENT_DIR, 'blog');
const LLMS_TXT = path.join(ROOT, 'public', 'llms.txt');

interface MermaidBlock {
  startLine: number;
  code: string;
}

async function collectMarkdownFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdownFiles(fullPath)));
    } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name)) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

function parseFrontmatter(content: string): { draft: boolean; title: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return { draft: false, title: '' };
  }
  const fm = match[1];
  const draft = /^\s*draft\s*:\s*true\s*$/m.test(fm);
  const titleMatch = fm.match(/^\s*title\s*:\s*['"]?(.+?)['"]?\s*$/m);
  return {
    draft,
    title: titleMatch ? titleMatch[1] : '',
  };
}

function extractMermaidBlocks(content: string): MermaidBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: MermaidBlock[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let isMermaid = false;
  let startLine = 0;
  let buffer: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!inFence) {
      const open = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`~]*)/);
      if (open) {
        inFence = true;
        fenceChar = open[1][0];
        fenceLen = open[1].length;
        isMermaid = open[2].toLowerCase() === 'mermaid';
        startLine = i + 1;
        buffer = [];
      }
      continue;
    }

    const closePattern = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
    if (closePattern.test(line)) {
      if (isMermaid) {
        blocks.push({ startLine, code: buffer.join('\n').trim() });
      }
      inFence = false;
      isMermaid = false;
      buffer = [];
      continue;
    }

    if (isMermaid) {
      buffer.push(line);
    }
  }

  return blocks;
}

async function main(): Promise<void> {
  const errors: string[] = [];
  const isDocsMode = process.env.NAVFOLIO_CONTENT_SOURCE === 'docs';

  // 1. Check that every published blog post is indexed in public/llms.txt (personal content mode)
  let checkedPosts = 0;
  if (!isDocsMode) {
    const llmsText = await readFile(LLMS_TXT, 'utf-8');
    const blogFiles = await collectMarkdownFiles(BLOG_DIR);

    for (const file of blogFiles) {
      const text = await readFile(file, 'utf-8');
      const { draft, title } = parseFrontmatter(text);
      if (draft) {
        continue;
      }
      checkedPosts += 1;
      const slug = path.basename(file).replace(/\.(md|mdx)$/i, '');
      const expectedPath = `/blog/${slug}/`;
      if (!llmsText.includes(expectedPath)) {
        const displayTitle = title || slug;
        errors.push(
          `public/llms.txt missing published post '${slug}'. Add:\n` +
            `  - [${displayTitle}](https://moyueheng.github.io${expectedPath})`,
        );
      }
    }
  }

  // 2. Validate Mermaid blocks in src/content/**/*.{md,mdx}
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
  const contentFiles = await collectMarkdownFiles(CONTENT_DIR);
  let checkedDiagrams = 0;

  for (const file of contentFiles) {
    const text = await readFile(file, 'utf-8');
    const blocks = extractMermaidBlocks(text);
    const rel = path.relative(ROOT, file);

    for (const block of blocks) {
      checkedDiagrams += 1;
      if (!block.code) {
        errors.push(`${rel}:${block.startLine}: empty mermaid block`);
        continue;
      }
      try {
        await mermaid.parse(block.code);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${rel}:${block.startLine}: mermaid parse error: ${msg}`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`Content check failed with ${errors.length} error(s):\n`);
    for (const e of errors) {
      console.error(`- ${e}`);
    }
    process.exit(1);
  }

  console.log(
    `Content check passed (${checkedPosts} published blog post(s) indexed in llms.txt, ${checkedDiagrams} mermaid diagram(s) parsed).`,
  );
}

await main();
