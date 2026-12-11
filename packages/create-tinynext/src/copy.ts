import { manager } from "./manager.ts";

/** Everything it says: the steps in order, then --help, then what goes wrong. */
export const copy = {
  intro: "tinynext",
  folder: { message: "What's the site called?", fallback: "my-site" },
  workers: "Deploy to Cloudflare Workers?",
  made: (folder: string, workers: boolean) =>
    `Created ${folder}${workers ? " for Cloudflare Workers" : ""}`,
  converted: (folder: string, target: string) =>
    `Converted ${folder === "." ? "this site" : folder} to tinynext${
      { static: "", workers: " for Cloudflare Workers", server: " with a Node.js server" }[target]
    }`,
  convertedLeft: "It's converted. Do what's listed above, then build.",
  convert: {
    ask: (kind: string) =>
      `This is ${{ next: "a Next.js", opennext: "an OpenNext", vinext: "a vinext" }[kind]} site. Convert it to tinynext?`,
    changesAsk: "It has changes git hasn't committed. Convert anyway?",
    changes: "Commit its changes first, so the conversion can be undone with git.",
    server: (reason: string) => `It needs a server: ${reason}.`,
  },
  installing: () => `Installing with ${manager}`,
  next: "Next",
  outro: "It's ready.",
  cancelled: "Nothing was made.",

  help: `Usage: ${manager} create tinynext <folder>${manager === "npm" ? " --" : ""} [options]

Makes a site. In a terminal it asks for what's left out.
In a Next.js, OpenNext or vinext site's folder, it converts that site.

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
