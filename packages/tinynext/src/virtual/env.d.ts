import type { Host } from "../server/host.js";

/** What the site runs on. null in dev and while building, except on Workers, which are there then too. */
export declare const host: Host | null;
export declare const dev: boolean;
/** Whether the site has a server. Without, nothing may read the request. */
export declare const server: boolean;
/** Whether the server resizes images. */
export declare const resizes: boolean;
/** Whether a client component calls useParams(). */
export declare const usesParams: boolean;
/** The secret that signs what server actions are bound to, on the server only. */
export declare const key: string;
/** This build's. */
export declare const version: string;
