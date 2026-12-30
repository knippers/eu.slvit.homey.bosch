import { randomBytes } from "crypto";

const MAX_TEXT_LENGTH = 2000;

/**
 * Holds scanned QR texts between the scan page and the pairing page that opened
 * it. Texts can contain a password, so they are kept in memory only and removed
 * once read.
 */
export class ScanInbox {
  private readonly texts = new Map<string, string | null>();

  /** Starts accepting scans and returns the secret code that identifies them. */
  open(): string {
    const code = randomBytes(16).toString("hex");
    this.texts.set(code, null);
    return code;
  }

  close(code: string) {
    this.texts.delete(code);
  }

  receive(code: unknown, text: unknown): boolean {
    if (typeof code !== "string" || !this.texts.has(code)) return false;
    if (typeof text !== "string" || !text || text.length > MAX_TEXT_LENGTH) {
      return false;
    }
    this.texts.set(code, text);
    return true;
  }

  take(code: string): string | null {
    const text = this.texts.get(code) ?? null;
    if (text !== null) this.texts.set(code, null);
    return text;
  }
}
