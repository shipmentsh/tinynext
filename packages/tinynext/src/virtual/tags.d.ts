import type { Rendered, Tags } from "../document.js";
import type { Route } from "../server/routing.js";

export declare function tagsFor(route: Route, page: Rendered): Tags & { part?: string };
