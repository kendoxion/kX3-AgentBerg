export function normalizeGatewayUrl(rawUrl: string): string;
export function signSetupPayload(gatewayUrl: string, accessKey: string, ts: number | string): string;
export function buildSetupLink(
  gatewayUrl: string,
  accessKey: string,
  ts?: number,
): { url: string; ts: number; sig: string; link: string };
export function generateQrMatrix(text: string): {
  version: number;
  size: number;
  mask: number;
  matrix: Uint8Array[];
};
export function renderTerminalQr(
  text: string,
  options?: { quietZone?: number; asciiOnly?: boolean },
): string;
