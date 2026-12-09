import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handle } from './handler.ts';
import type { Runtime } from './handler.ts';
/** The Node adapter preserves HTTP request headers instead of reconstructing a headerless request. */
export function nodeHandler(runtime: Runtime = {}) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const path = req.url ?? '/';
      // Do not accept absolute-form or network-path targets in this local origin server.
      if (!path.startsWith('/') || path.startsWith('//')) {
        res.writeHead(400, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' });
        res.end('Invalid request target');
        return;
      }
      const headers = new Headers();
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
      const origin = 'http://127.0.0.1';
      // The service only supports GET/HEAD; drain ignored request bodies without buffering.
      req.resume();
      const response = await handle(
        new Request(origin + path, { method: req.method ?? 'GET', headers }),
        runtime,
      );
      const body = await response.arrayBuffer();
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(body));
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' });
      res.end('Internal server error');
    }
  };
}
export function createNodeServer(runtime: Runtime = {}) {
  return createServer(nodeHandler(runtime));
}
