/**
 * "homey app run" sets DEBUG=1. An installed app runs without it, so the token
 * stays out of logs and crash reports there.
 */
export function logToken(log: (...args: unknown[]) => void, token: string) {
  if (process.env.DEBUG === "1") log("Access token (debug only):", token);
}
