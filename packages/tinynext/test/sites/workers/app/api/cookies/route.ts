import { NextResponse } from "next/server";

export function GET() {
  const response = NextResponse.json({ set: true });
  response.cookies.set("seen", "yes", { path: "/" });
  return response;
}

export async function POST(_: Request, { params }: RouteContext<"/api/cookies">) {
  return Response.json(await params);
}
