declare const app: {
  fetch(request: Request, env?: unknown, worker?: unknown): Promise<Response>;
};
export default app;
