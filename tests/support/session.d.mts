export function session(): Promise<{ url: string; close: () => Promise<unknown> }>;
