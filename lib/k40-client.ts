import https from "https";
import { Resource, TokenInfo } from "./types";

const AUTH_PORT = 9442;
const DATA_PORT = 9443;
const TIMEOUT_MS = 10_000;

/** Name under which the token is listed on the gateway. */
export const CLIENT_NAME = "homey-bosch-heat-pump";

export type K40ErrorCode =
  | "button_not_pressed"
  | "wrong_credentials"
  | "token_rejected"
  | "token_list_full"
  | "not_found"
  | "unreachable"
  | "unexpected_response";

export class K40Error extends Error {
  constructor(
    readonly code: K40ErrorCode,
    message: string
  ) {
    super(message);
    this.name = "K40Error";
  }
}

// The gateway uses a self-signed certificate that names a device ID instead of
// its address, so it cannot be verified. Bosch's own examples skip this check
// too. Only these requests skip it, not the rest of the app.
const agent = new https.Agent({ rejectUnauthorized: false });

interface Response {
  status: number;
  body: string;
}

function request(
  host: string,
  port: number,
  path: string,
  options: { token?: string; form?: Record<string, string> } = {}
): Promise<Response> {
  const body = options.form && new URLSearchParams(options.form).toString();
  const headers: Record<string, string | number> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (body !== undefined) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    headers["Content-Length"] = Buffer.byteLength(body);
  }

  return new Promise((resolve, reject) => {
    const fail = (err: Error) =>
      reject(new K40Error("unreachable", `${host}:${port}: ${err.message}`));

    const req = https.request(
      {
        host,
        port,
        path,
        method: body === undefined ? "GET" : "POST",
        headers,
        agent,
        timeout: TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", fail);
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          })
        );
      }
    );
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", fail);
    req.end(body);
  });
}

function parse<T>(response: Response, path: string): T {
  if (response.status < 200 || response.status > 299) {
    throw new K40Error("unexpected_response", `${path}: HTTP ${response.status}`);
  }
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new K40Error("unexpected_response", `${path}: response is not JSON`);
  }
}

/** The label prints the password with hyphens that are not part of it. */
export function cleanPassword(password: string): string {
  return password.replace(/[-\s]/g, "");
}

/**
 * Creates an access token. The gateway only allows this within 5 minutes after
 * the WLAN and Wireless buttons were pressed together. Tokens do not expire.
 */
export async function createToken(
  host: string,
  login: string,
  password: string
): Promise<string> {
  const path = "/auth/token";
  const response = await request(host, AUTH_PORT, path, {
    form: {
      grant_type: "password",
      username: login,
      password: cleanPassword(password),
      client_name: CLIENT_NAME,
    },
  });

  if (response.status === 412) {
    throw new K40Error("button_not_pressed", "Physical proximity not proven");
  }
  if (response.status === 400 || response.status === 401) {
    throw new K40Error("wrong_credentials", "Login or password not accepted");
  }
  if (response.status === 507) {
    throw new K40Error("token_list_full", "Token database full");
  }

  const { access_token: token } = parse<{ access_token?: string }>(response, path);
  if (!token) {
    throw new K40Error("unexpected_response", `${path}: no token in response`);
  }
  return token;
}

/** Read-only client for one gateway. */
export class K40Client {
  constructor(
    private readonly host: string,
    private readonly token: string
  ) {}

  async get(path: string): Promise<Resource> {
    const response = await request(this.host, DATA_PORT, path, {
      token: this.token,
    });
    if (response.status === 401) {
      throw new K40Error("token_rejected", `${path}: token not accepted`);
    }
    if (response.status === 404) {
      throw new K40Error("not_found", `${path}: not available`);
    }
    return parse<Resource>(response, path);
  }

  /** Like get(), but returns null for resources this appliance does not have. */
  async getOptional(path: string): Promise<Resource | null> {
    try {
      return await this.get(path);
    } catch (err) {
      if (err instanceof K40Error && err.code === "not_found") return null;
      throw err;
    }
  }

  /**
   * Revokes this client's own token. The gateway keeps a limited number of
   * tokens and only lets a token revoke itself, but it does not say which ID
   * belongs to it. Trying another ID is harmless: that returns 401.
   */
  async revokeToken(): Promise<"revoked" | "already gone" | "still valid"> {
    const path = "/auth/token";
    const response = await request(this.host, AUTH_PORT, path, {
      token: this.token,
    });
    if (response.status === 401) {
      return (await this.isAccepted()) ? "still valid" : "already gone";
    }
    const tokens = parse<TokenInfo[]>(response, path)
      .filter((item) => item.client_name === CLIENT_NAME)
      .sort((a, b) => b.created_at - a.created_at);

    for (const { token_id } of tokens) {
      const result = await request(this.host, AUTH_PORT, "/auth/revoke", {
        token: this.token,
        form: { token_id: String(token_id), usage_type: "private" },
      });
      if (result.status >= 200 && result.status <= 299) return "revoked";
    }
    return "still valid";
  }

  private async isAccepted(): Promise<boolean> {
    try {
      await this.get("/gateway/brand");
      return true;
    } catch (err) {
      if (err instanceof K40Error && err.code === "token_rejected") return false;
      throw err;
    }
  }
}
