export function serve(mounts: Record<string, string>): Promise<{ origin: string; close(): Promise<unknown> }>;
