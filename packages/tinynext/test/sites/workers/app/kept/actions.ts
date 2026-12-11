"use server";

import { revalidatePath } from "next/cache";

export async function remake() {
  revalidatePath("/kept");
}
