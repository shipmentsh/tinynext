"use server";

import { redirect } from "next/navigation";

export async function save(id: number, form: FormData) {
  redirect(`/thanks?name=${id}-${form.get("text") as string}-${form.has("$args")}`);
}

export async function remove(form: FormData) {
  redirect(`/thanks?name=${form.get("text") as string}`);
}

export async function jump() {
  redirect("/fields#top");
}
