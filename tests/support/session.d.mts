export function session(): Promise<{ url: string; close: () => Promise<unknown> }>;
type Json = (route: string, options?: object) => Promise<Response>;
export function serve(
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{
  api: Json;
  json: <T>(
    route: string,
    options: object,
    validator: (v: unknown) => v is T,
    status?: number,
  ) => Promise<T>;
  refused: (route: string, options: object, status: number, pattern?: RegExp) => Promise<void>;
  until: (id: string, done: (run: unknown) => boolean, what: string) => Promise<unknown>;
  exited: Promise<number | null>;
  output: () => string;
  stop: (signal?: NodeJS.Signals) => Promise<number | null>;
}>;
