export declare function encodeCursor(payload: Record<string, unknown> | undefined): string | undefined;
export declare function decodeCursor<T = Record<string, unknown>>(cursor: string | undefined): T | undefined;
