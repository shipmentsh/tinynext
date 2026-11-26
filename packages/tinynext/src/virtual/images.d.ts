import type { ImageLoader } from "../image.ts";

/** The site's own, instead of ours. */
export declare const loader: ImageLoader | undefined;
export declare const deviceSizes: number[];
export declare const imageSizes: number[];
export declare const qualities: number[];
/** Of the files the build makes. */
export declare const extension: string;
/** What the paths of built files start with. */
export declare const assets: string;
/** Whether images are shown as they are. */
export declare const unoptimized: boolean;
/** Whether those that aren't imported can be resized here. */
export declare const strings: boolean;
/** Sources of the RegExps of other sites' images. */
export declare const patterns: string[];
/** What the Worker answers with, in order. */
export declare const formats: string[];
