import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/guarded" && !request.cookies.has("pass")) {
    const url = request.nextUrl.clone();
    url.pathname = "/about";
    return NextResponse.redirect(url);
  }
  if (pathname === "/renamed") return NextResponse.rewrite(new URL("/about", request.url));
  if (pathname === "/swapped") return NextResponse.rewrite(new URL("/kept", request.url));
  const headers = new Headers(request.headers);
  headers.set("x-middleware", "ran");
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-matched", pathname);
  return response;
}

export const config = { matcher: ["/about", "/guarded", "/renamed", "/swapped", "/kept/:path*"] };
