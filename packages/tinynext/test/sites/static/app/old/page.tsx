import { permanentRedirect } from "next/navigation";

export default function Page() {
  permanentRedirect("/pricing?from=old&x=1");
}
