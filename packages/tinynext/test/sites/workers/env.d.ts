declare module "cloudflare:workers" {
  export const env: { POSTS: { get(key: string): Promise<string | null> }; GREETING: string };
}
