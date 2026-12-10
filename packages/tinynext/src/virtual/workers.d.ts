interface ImagesBinding {
  input(stream: ReadableStream): {
    transform(options: { width: number }): {
      output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
    };
  };
}

export declare const env: {
  ASSETS: { fetch(request: URL | Request): Promise<Response> };
  /** Not in dev, or on a site whose Worker resizes none. */
  IMAGES?: ImagesBinding;
};
