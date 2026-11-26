import { store } from "../server/store.js";

/** In a server action: the page that called it loads again. */
export function refresh() {
  store().revalidate = true;
}

export const revalidatePath = (_path?: string, _type?: "layout" | "page") => refresh();
