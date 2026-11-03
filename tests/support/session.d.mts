export function session(): Promise<{ url: string; close: () => Promise<unknown> }>;
type Json = (route: string, options?: object) => Promise<Response>;
export interface Served {
  url: string;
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
}
export function serve(args: string[], env: NodeJS.ProcessEnv): Promise<Served>;
export function experimentSession(options?: {
  allowRuns?: boolean;
  hold?: boolean;
}): Promise<Served & { dir: string; close: () => Promise<void> }>;
