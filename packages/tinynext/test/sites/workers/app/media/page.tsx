import { cookies } from "next/headers";
import Image from "next/image";

import { Gallery } from "../../components/gallery";
import photo from "../../components/photo.jpg";

export default async function Page() {
  return (
    <main>
      <h1>{(await cookies()).get("name")?.value}</h1>
      <Image id="first" src={photo} alt="" width={400} priority placeholder="blur" />
      <Image id="public" src="/photo.jpg" alt="" width={300} height={225} />
      <Gallery />
    </main>
  );
}
