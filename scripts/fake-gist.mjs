#!/usr/bin/env node
// A stand-in for GitHub's Gist API, so a development build can sync without a real account:
//
//   node scripts/fake-gist.mjs [port] [file]
//   BOBTY_GIST_API=http://127.0.0.1:4848 yarn tauri dev
//
// Any token works, except: one with "bad" in it is rejected, one with "noscope" may not use Gists.
// The Gists are kept in the file when one is given, else in memory. Listens on 127.0.0.1 only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 4848);
const store = process.argv[3];
const base = `http://127.0.0.1:${port}`;
const gists = new Map(store && existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : []);

const show = (gist, withContent) => ({
  ...gist,
  files: Object.fromEntries(
    Object.entries(gist.files).map(([name, content]) => [
      name,
      { filename: name, truncated: false, raw_url: `${base}/raw/${gist.id}`, ...(withContent && { content }) },
    ]),
  ),
});

function route(method, url, token, body) {
  const id = url.pathname.split('/')[2];

  if (!token || token.includes('bad')) return [401, {}];
  if (token.includes('noscope')) return [method === 'GET' && id ? 404 : 403, {}];

  const files = Object.entries(body.files ?? {}).map(([name, file]) => [name, file.content]);
  const updated_at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

  if (method === 'GET' && !id) {
    const [page, size] = [Number(url.searchParams.get('page') ?? 1), Number(url.searchParams.get('per_page') ?? 30)];

    return [200, [...gists.values()].slice((page - 1) * size, page * size).map((gist) => show(gist, false))];
  }
  if (method === 'POST' && !id) {
    const gist = {
      id: crypto.randomUUID().replaceAll('-', ''),
      description: body.description,
      public: body.public,
      updated_at,
      files: Object.fromEntries(files),
    };
    gists.set(gist.id, gist);

    return [201, show(gist, true)];
  }

  const gist = gists.get(id);

  if (!gist) return [404, {}];
  if (method === 'GET') return [200, show(gist, true)];
  if (method === 'PATCH') {
    Object.assign(gist.files, Object.fromEntries(files));
    gist.updated_at = updated_at;

    return [200, show(gist, true)];
  }
  if (method === 'DELETE') {
    gists.delete(id);

    return [204];
  }

  return [405, {}];
}

createServer(async (request, response) => {
  let text = '';
  for await (const chunk of request) text += chunk;

  const token = request.headers.authorization?.replace('Bearer ', '');
  const [status, answer] = route(request.method, new URL(request.url, base), token, text ? JSON.parse(text) : {});

  if (store && request.method !== 'GET') writeFileSync(store, JSON.stringify([...gists]));
  console.log(request.method, request.url, status);
  response.writeHead(status, { 'content-type': 'application/json' }).end(answer && JSON.stringify(answer));
}).listen(port, '127.0.0.1', () => console.log(`Gists at ${base}`));
