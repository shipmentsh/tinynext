/// <reference path="./vite.d.ts" />
/// <reference path="./font.d.ts" />
/// <reference path="./google-fonts.d.ts" />
/// <reference path="./mdx.d.ts" />
/// <reference path="./next.d.ts" />
/// <reference path="./react.d.ts" />

declare namespace NodeJS {
  interface ProcessEnv {
    [name: string]: string | undefined;
  }
  interface Process {
    env: ProcessEnv;
  }
}
declare var process: NodeJS.Process;

/** The params in a path such as /blog/[slug]. */
type ParamsOf<Path extends string> = Path extends `${infer Start}/${infer Rest}`
  ? ParamsOf<Start> & ParamsOf<Rest>
  : Path extends `[[...${infer Name}]]`
    ? { [Key in Name]?: string[] }
    : Path extends `[...${infer Name}]`
      ? { [Key in Name]: string[] }
      : Path extends `[${infer Name}]`
        ? { [Key in Name]: string }
        : {};

interface PageProps<Path extends string> {
  params: Promise<ParamsOf<Path>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}
interface LayoutProps<Path extends string> {
  params: Promise<ParamsOf<Path>>;
  children: import("react").ReactNode;
}
interface RouteContext<Path extends string> {
  params: Promise<ParamsOf<Path>>;
}
