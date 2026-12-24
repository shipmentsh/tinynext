import type { PageTags, Rendered } from "../document.js";
import type { Route } from "../server/routing.js";

export declare function tagsFor(route: Route, page: Rendered): PageTags;
