import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { constants, createGzip } from "node:zlib";

export interface Handler {
  fetch(request: Request, context?: { waitUntil(promise: Promise<unknown>): void }): unknown;
}

const HOST = /^[\w.-]+(:\d+)?$|^\[[\da-f:.]+\](:\d+)?$/i;

/** Node's request as a standard one. Throws when it isn't valid. */
export function toRequest(request: IncomingMessage) {
  const { originalUrl } = request as IncomingMessage & { originalUrl?: string };
  const at = originalUrl ?? request.url!;
  const host = request.headers.host || "localhost";
  if (!at.startsWith("/") || !HOST.test(host)) throw new Error("The request's URL isn't valid.");
  // A proxy in front, which has the certificate, says so.
  const forwarded = String(request.headers["x-forwarded-proto"] ?? "").split(",")[0]!;
  const secure = "encrypted" in request.socket || forwarded.trim() === "https";
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers))
    if (typeof value === "string" && !name.startsWith(":")) headers.set(name, value);
  const body = request.method !== "GET" && request.method !== "HEAD";
  // Not resolved against the host, since a path that starts with // would be another one.
  return new Request(new URL(`${secure ? "https" : "http"}://${host}${at}`), {
    method: request.method!,
    headers,
    ...(body && { body: Readable.toWeb(request) as ReadableStream, duplex: "half" as const }),
  });
}

/** Text, which gets smaller. Not events, which would wait for more of them. */
const TEXT =
  /^(text\/(?!event-stream)|application\/(json|javascript|xml|wasm)\b|[\w.-]+\/[\w.-]+\+(json|xml)\b)/;

/** Says a response is gzipped when it's worth it, and whether it is. */
function zips(request: IncomingMessage, { status, body, headers }: Response) {
  if (!TEXT.test(headers.get("content-type") ?? "") || headers.has("content-encoding"))
    return false;
  if (/no-transform/.test(headers.get("cache-control") ?? "")) return false;
  if (!/\baccept-encoding\b/i.test(headers.get("vary") ?? ""))
    headers.append("vary", "accept-encoding");
  const accepts = /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(
    String(request.headers["accept-encoding"] ?? ""),
  );
  const size = Number(headers.get("content-length") ?? Infinity);
  if (!accepts || !body || status === 206 || size < 1000) return false;
  headers.set("content-encoding", "gzip");
  headers.delete("content-length");
  headers.delete("accept-ranges");
  const etag = headers.get("etag");
  if (etag && !etag.startsWith("W/")) headers.set("etag", `W/${etag}`);
  return true;
}

/** Answers Node's request with a standard response. */
export async function send(
  request: IncomingMessage,
  response: ServerResponse,
  from: Response,
  zip = false,
) {
  const head = request.method === "HEAD";
  // Those of a fetched response can't be changed.
  const answer = zip && !head ? new Response(from.body, from) : from;
  const zipped = zip && !head && zips(request, answer);
  response.statusCode = answer.status;
  response.setHeaders(answer.headers);
  // The browser may have left.
  if (response.destroyed || head) {
    await answer.body?.cancel();
    if (!response.destroyed) response.end();
    return;
  }
  if (!answer.body) return void response.end();
  const body = Readable.fromWeb(answer.body as never);
  if (zipped) await pipeline(body, createGzip({ flush: constants.Z_SYNC_FLUSH }), response);
  else await pipeline(body, response);
}

/** A listener for Node's server, and the work that goes on after its answers. */
export function listener(handler: Handler) {
  const pending = new Set<Promise<unknown>>();
  const context = {
    waitUntil(promise: Promise<unknown>) {
      const work = promise.catch(console.error).finally(() => pending.delete(work));
      pending.add(work);
    },
  };
  const listen = async (request: IncomingMessage, response: ServerResponse) => {
    let asked: Request;
    try {
      asked = toRequest(request);
    } catch {
      response.statusCode = 400;
      return void response.end();
    }
    try {
      await send(request, response, (await handler.fetch(asked, context)) as Response, true);
    } catch (error) {
      // The browser left before the end.
      if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE")
        console.error(error);
      if (response.headersSent) return void response.destroy();
      response.statusCode = 500;
      response.end("Internal server error");
    }
  };
  return {
    listen: (request: IncomingMessage, response: ServerResponse) => void listen(request, response),
    pending,
  };
}

/** How long requests have to end once the server is told to stop. */
const GRACE = 10000;

/** Serves the site on PORT, or 3000. HOST is which address, and all of them without one. */
export function start(handler: Handler) {
  const { listen, pending } = listener(handler);
  const server = http.createServer(listen);
  // Longer than the minute load balancers keep theirs, which would use one that's closed.
  server.keepAliveTimeout = 65000;
  // Not HOSTNAME, which containers have as their own name.
  server.listen(Number(process.env.PORT || 3000), process.env.HOST || undefined, () => {
    const address = server.address();
    console.log(`Listening on port ${typeof address === "object" ? address?.port : address}`);
  });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), GRACE).unref();
    server.close(() => void Promise.all(pending).then(() => process.exit(0)));
    // Browsers keep their connections once they have their answers.
    setInterval(() => server.closeIdleConnections(), 100).unref();
  };
  // Not once: the same signal can come twice, as from a terminal and npm, and would end it there.
  process.on("SIGTERM", stop).on("SIGINT", stop);
}
