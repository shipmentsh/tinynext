import { cookies } from "next/headers";
import { NextResponse, after } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  after(() => console.log("after the response"));
  return NextResponse.json({ q: request.nextUrl.searchParams.get("q") });
}

export async function POST(request: Request) {
  (await cookies()).set("posted", "yes");
  return Response.json({ got: await request.text() });
}
