import { requestCookies } from "../server/request.js";
import { read, store } from "../server/store.js";

export const cookies = () =>
  read("cookies()", ({ headers }) => (store().cookies ??= requestCookies(headers.get("cookie"))));

export const headers = () =>
  read("headers()", (request): Omit<Headers, "append" | "delete" | "set"> => request.headers);
