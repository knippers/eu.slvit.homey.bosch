import type Homey from "homey/lib/Homey";
import type { ScanInbox } from "./lib/scan-inbox";

module.exports = {
  /**
   * Receives the text of the QR code from assets/scan/index.html. This endpoint
   * is public because that page has no Homey session. It only accepts a text
   * for a one-time code that an open pairing page handed out.
   */
  async submitScan({ homey, body }: { homey: Homey; body: unknown }) {
    const { code, text } = (body ?? {}) as { code?: unknown; text?: unknown };
    const { scans } = homey.app as unknown as { scans: ScanInbox };
    if (!scans.receive(code, text)) throw new Error("Scan not accepted");
    return true;
  },
};
