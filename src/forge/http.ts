// VS Code patches these modules by name to apply its proxy and certificate settings.
import * as http from 'http';
import * as https from 'https';

const TIMEOUT_MS = 20_000;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    host: string,
  ) {
    super(`${host} answered with HTTP ${status}`);
    this.name = 'HttpError';
  }
}

export interface Request {
  headers: Record<string, string>;
  /** Follow one redirect, without the headers: they may hold a token for the first server only. */
  redirect?: boolean;
}

export function get(url: string, { headers, redirect }: Request): Promise<string> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === 'http:' ? http : https;
    const request = transport.request(target, { headers: { 'User-Agent': 'Jetik', ...headers } }, (response) => {
      const status = response.statusCode ?? 0;
      const { location } = response.headers;
      if (redirect && status >= 300 && status < 400 && location) {
        response.resume();
        resolve(get(new URL(location, target).href, { headers: {} }));
        return;
      }
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (status >= 200 && status < 300) resolve(body);
        else reject(new HttpError(status, body, target.host));
      });
    });
    request.setTimeout(TIMEOUT_MS, () => request.destroy(new Error(`${target.host} did not answer in time`)));
    request.on('error', reject);
    request.end();
  });
}

export async function getJson<T>(url: string, request: Request): Promise<T> {
  const body = await get(url, request);
  try {
    return JSON.parse(body) as T;
  } catch {
    // Typically a login page of a proxy or VPN.
    throw new Error(`${new URL(url).host} did not answer with JSON`);
  }
}
