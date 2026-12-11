import type { NextRequest } from "next/server";

export const revalidate = 2;

export function GET(request: NextRequest) {
  return new Response(request.headers.get("cookie") ?? "nobody");
}
