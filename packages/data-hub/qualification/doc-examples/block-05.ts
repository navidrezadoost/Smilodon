// APPLICATION-OWNED. You control storage, refresh, and expiry. Never expose tokens to Data Hub.
export type CredentialProvider = () => string | null | Promise<string | null>;

// A concrete example backed by an in-memory token your auth flow sets:
let currentToken: string | null = null;
export function setAccessToken(token: string | null): void { currentToken = token; }
export const credentials: CredentialProvider = () => currentToken;
