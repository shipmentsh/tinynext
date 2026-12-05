interface ImagesBinding {
  input(stream: ReadableStream): {
    transform(options: { width: number }): {
      output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
    };
  };
}

/** null where there's no Worker. */
export declare const bindings: {
  ASSETS: { fetch(request: URL | Request): Promise<Response> };
  /** Not on every host. */
  IMAGES?: ImagesBinding;
} | null;
export declare const dev: boolean;
/** Whether the site runs on Workers. Without, nothing may read the request. */
export declare const workers: boolean;
/** Whether the Worker resizes images. */
export declare const resizes: boolean;
/** Whether a client component calls useParams(). */
export declare const usesParams: boolean;
/** The secret that signs what server actions are bound to, on the server only. */
export declare const key: string;
