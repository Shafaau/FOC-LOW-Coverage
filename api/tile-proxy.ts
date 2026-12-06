import type { IncomingMessage, ServerResponse } from 'http';

const MAX_TILE_BYTES = 5 * 1024 * 1024;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }

  return false;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }

  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const rawUrl = reqUrl.searchParams.get('url') || '';

  if (!rawUrl || rawUrl.length > 2048) {
    res.statusCode = 400;
    res.end('Invalid tile URL');
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.statusCode = 400;
    res.end('Malformed tile URL');
    return;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    res.statusCode = 400;
    res.end('Unsupported protocol');
    return;
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    res.statusCode = 403;
    res.end('Blocked host');
    return;
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(6000),
      headers: {
        'User-Agent': 'Fuvahmulah-GIS-Exporter/1.0',
        Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
    });

    if (!upstream.ok) {
      res.statusCode = upstream.status;
      res.end('Tile unavailable');
      return;
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      res.statusCode = 415;
      res.end('Upstream response is not an image');
      return;
    }

    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > MAX_TILE_BYTES) {
      res.statusCode = 413;
      res.end('Tile exceeds max allowed size');
      return;
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_TILE_BYTES) {
      res.statusCode = 413;
      res.end('Tile exceeds max allowed size');
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.end(Buffer.from(arrayBuffer));
  } catch {
    res.statusCode = 502;
    res.end('Failed to fetch tile');
  }
}
