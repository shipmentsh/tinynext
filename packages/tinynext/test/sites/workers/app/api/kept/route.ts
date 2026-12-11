export const revalidate = 2;

export function GET() {
  return Response.json({ made: Date.now() });
}

export function POST() {
  return new Response(null, { status: 204 });
}
