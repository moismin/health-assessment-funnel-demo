import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { handleApiRequest } from "../src/api-handler.ts";
import { Store } from "../src/store.ts";

function toHeaders(req: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  return headers;
}

async function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

/**
 * Thin Node HTTP -> Web Request adapter. All routing, validation, response
 * projection and error handling is delegated to the same `handleApiRequest`
 * used by the Next.js Route Handler, so these tests exercise production code.
 */
async function handle(req: IncomingMessage, res: ServerResponse, store: Store): Promise<void> {
  try {
    const host = req.headers.host ?? "127.0.0.1";
    const headers = toHeaders(req);
    const body = await readBody(req);
    const request = new Request(new URL(req.url ?? "/", `http://${host}`), {
      method: req.method,
      headers,
      ...(body ? { body: new Uint8Array(body) } : {}),
    });
    const response = await handleApiRequest(request, store);

    res.statusCode = response.status;
    response.headers.forEach((value, name) => {
      if (name.toLowerCase() === "set-cookie") return;
      res.setHeader(name, value);
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    const payload = Buffer.from(await response.arrayBuffer());
    res.setHeader("Content-Length", payload.length);
    res.end(payload);
  } catch (error) {
    console.error("Unhandled test harness error:", error);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "test harness failure" } }));
  }
}

export function createApiTestHarness(options: { databaseUrl?: string } = {}): { server: Server; close: () => Promise<void> } {
  const store = new Store(options.databaseUrl ?? process.env.DATABASE_URL);
  const server = createServer((req, res) => { void handle(req, res, store); });
  return { server, close: () => store.close() };
}
