declare module "next/font" {
  type Display = "auto" | "block" | "swap" | "fallback" | "optional";

  export interface NextFont {
    className: string;
    style: { fontFamily: string; fontWeight?: number; fontStyle?: string };
  }
  export type NextFontWithVariable = NextFont & { variable: string };
  type Made<Variable> = Variable extends string ? NextFontWithVariable : NextFont;

  interface Options<Variable> {
    display?: Display;
    /** A CSS variable for the family, which `variable` of the font sets. */
    variable?: Variable;
    /** Whether pages that use it fetch it first. They do. */
    preload?: boolean;
    fallback?: string[];
  }

  interface GoogleOptions<Variable> extends Options<Variable> {
    weight?: string | string[];
    style?: string | string[];
    /** Those that are fetched first. */
    subsets?: string[];
    axes?: string[];
    /** Whether text takes the same space until the font is there. It does. */
    adjustFontFallback?: boolean;
  }

  interface LocalOptions<Variable> extends Options<Variable> {
    src: string | { path: string; weight?: string; style?: string }[];
    weight?: string;
    style?: string;
    adjustFontFallback?: "Arial" | "Times New Roman" | false;
    declarations?: { prop: string; value: string }[];
  }

  type Variable = `--${string}` | undefined;
  export type GoogleFont = <V extends Variable = undefined>(
    options?: GoogleOptions<V>,
  ) => Made<V>;
  export type LocalFont = <V extends Variable = undefined>(options: LocalOptions<V>) => Made<V>;
}
declare module "next/font/local" {
  const localFont: import("next/font").LocalFont;
  export default localFont;
}
