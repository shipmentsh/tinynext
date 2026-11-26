import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

async function remember(form: FormData) {
  "use server";
  (await cookies()).set("note", form.get("note") as string);
  revalidatePath("/new");
}

export default async function Page() {
  const note = (await cookies()).get("note")?.value ?? "none";
  return (
    <main>
      <p id="note">{note}</p>
      <form action={remember}>
        <input name="note" />
        <button id="remember">Remember</button>
      </form>
      <form
        action={async () => {
          "use server";
          redirect("/thanks?name=Di");
        }}
      >
        <button id="leave">Leave</button>
      </form>
    </main>
  );
}
