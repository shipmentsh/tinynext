"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export async function send(form: FormData) {
  if (!form.get("email")) return;
  redirect("/thanks");
}

export async function add(a: number, b: number) {
  return a + b;
}

export async function check(state: { tries: number; message: string }, form: FormData) {
  const tries = state.tries + 1;
  await new Promise((resolve) => setTimeout(resolve, 100));
  return { tries, message: form.get("email") ? "sent" : "no email" };
}

export async function remember(key: string, value: string, _form: FormData) {
  const jar = await cookies();
  jar.set({ name: key, value });
  redirect(`/thanks?${key}=${jar.get(key)?.value}`);
}

export async function name(form: FormData) {
  (await cookies()).set("name", form.get("name") as string, { httpOnly: true, sameSite: "lax" });
  revalidatePath("/contact");
}
