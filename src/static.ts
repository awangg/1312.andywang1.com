import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
};

interface File { body: Buffer; etag: string }
const files = new Map<string, { version: string; file: Promise<File> }>(); // everything served so far, so that slow downloads share one copy

/** Reads a file in public/, unless it is unchanged since last time. */
async function load(name: string): Promise<File> {
  const url = new URL(`../public/${name}`, import.meta.url);
  const { mtimeMs, size } = await stat(url);
  const version = `${mtimeMs} ${size}`;
  const known = files.get(name);
  if (known?.version === version) return known.file;
  const file = readFile(url).then(body => ({ body, etag: `"${createHash('sha256').update(body).digest('base64url')}"` }));
  files.set(name, { version, file }); // before it is read, so that requests at the same time share it too
  file.catch(() => files.delete(name));
  return file;
}

// Only our own scripts, styles, images and sockets, and no showing the site inside another.
const PAGE_POLICY = "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'";

/** Answers a request with a file in public/. */
export async function serveFile(req: IncomingMessage, res: ServerResponse) {
  const path = req.url!.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  const type = TYPES[extname(file)];
  try {
    // Only plain file and folder names, and folder names have no dots, so path traversal is impossible.
    if (!type || !/^([\w-]+\/)*[\w-]+\.\w+$/.test(file)) throw new Error('Not found');
    const { body, etag } = await load(file);
    res.setHeader('Cache-Control', 'no-cache'); // browsers keep a copy, but ask whether it has changed
    res.setHeader('ETag', etag);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (type.startsWith('text/html')) res.setHeader('Content-Security-Policy', PAGE_POLICY);
    if (req.headers['if-none-match']?.includes(etag)) res.writeHead(304).end();
    else res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}
