import { manager } from "./manager.ts";

/** Everything it says: the steps in order, then --help, then what goes wrong. */
export const copy = {
  intro: "tinynext",
  folder: { message: "What's the site called?", fallback: "my-site" },
  workers: "Is it for Cloudflare Workers? If not, it's static files for any host.",
  made: (folder: string, workers: boolean) =>
    `Made ${folder}, ${workers ? "for Cloudflare Workers" : "static files for any host"}`,
  installing: `Installing with ${manager}`,
  next: "Next",
  outro: "The site is in app/.",
  cancelled: "Nothing was made.",

  help: `Usage: ${manager} create tinynext <folder>${manager === "npm" ? " --" : ""} [options]

Makes a site. In a terminal it asks for what's left out.

  --workers     For Cloudflare Workers, or --no-workers for static files on any host
  --no-install  Leaves out installing its packages
  -h, --help    Shows this
`,

  errors: {
    option: (error: string) => `${error.split(". ")[0]}.\n\n${copy.help}`,
    name: "Name it with letters, digits and dashes, at most 63.",
    notEmpty: (folder: string) => `${folder} already has files in it. Pick another name.`,
    install: (folder: string) =>
      `${manager} install failed. Run it in ${folder} once that's fixed.`,
  },
};
