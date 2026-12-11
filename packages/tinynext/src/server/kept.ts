import { host, version } from "virtual:tinynext/env";

import { ReadsRequest } from "./store.js";
import type { Store } from "./store.js";

const MADE = "x-tinynext-made";
const YEAR = 31536000;

/** Pages being made again here, so each is made once at a time. */
const making = new Set<string>();
/** Those that read the request, so they're made for each. */
const reads = new Set<string>();

/** Where a page is kept. A new build has its own. */
const keyOf = (url: URL) => new URL(`${url.pathname}?tinynext=${version}`, url.origin);

/** A page `revalidate` keeps: made at most once in `seconds`, and answered with the last one while the next is made. */
export async function kept(
  seconds: number,
  url: URL,
  make: () => Promise<Response>,
  answer: () => Promise<Response>,
  after: Store["after"],
): Promise<Response> {
  const pages = host?.pages;
  const key = keyOf(url);
  if (reads.has(key.href)) return answer();
  const found = await pages?.get(key);
  if (found) {
    const age = Date.now() - Number(found.headers.get(MADE));
    if (age > seconds * 1000 && !making.has(key.href)) {
      making.add(key.href);
      after.push(async () => {
        try {
          await keep(key, await make());
        } catch (error) {
          // The page reads the request after all, or failed: the last one stays.
          if (!(error instanceof ReadsRequest)) console.error(error);
        } finally {
          making.delete(key.href);
        }
      });
    }
    return shared(found, seconds);
  }
  let made: Response;
  try {
    made = await make();
  } catch (error) {
    if (!(error instanceof ReadsRequest)) throw error;
    reads.add(key.href);
    return answer();
  }
  if (!keeps(made)) return made;
  const copy = made.clone();
  after.push(() => keep(key, copy));
  return shared(made, seconds);

  async function keep(at: URL, response: Response) {
    if (!pages || !keeps(response)) return;
    const copy = new Response(response.body, response);
    copy.headers.set(MADE, String(Date.now()));
    copy.headers.set("cache-control", `public, max-age=${YEAR}`);
    await pages.put(at, copy);
  }
}

const keeps = ({ status, headers }: Response) => status === 200 && !headers.has("set-cookie");

/** As Next.js answers: a CDN in front keeps it too. */
function shared(response: Response, seconds: number) {
  const answer = new Response(response.body, response);
  answer.headers.delete(MADE);
  answer.headers.set(
    "cache-control",
    `s-maxage=${seconds}, stale-while-revalidate=${YEAR - seconds}`,
  );
  return answer;
}

/** What revalidatePath names is made again when it's next asked for. */
export async function forget(url: URL) {
  await host?.pages?.delete(keyOf(url));
}
