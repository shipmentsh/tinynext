import app from "virtual:tinynext/app";

/** Answers the site's requests, for a Worker of your own to call. */
const site: { fetch(request: Request, env?: unknown, worker?: unknown): Promise<Response> } = app;
export default site;
