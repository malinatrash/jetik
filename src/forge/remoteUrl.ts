import type { ForgeKind } from './models';

export interface ForgeProject {
  kind: ForgeKind;
  /** Key for the stored token: host name, with the port for an HTTP(S) remote that has one. */
  host: string;
  /** `https://gitlab.com` */
  origin: string;
  /** `group/subgroup/project` */
  path: string;
}

/** Finds the project behind a git remote URL; undefined for local paths and unknown hosts. */
export function parseRemoteUrl(url: string, hosts: Readonly<Record<string, string>> = {}): ForgeProject | undefined {
  let scheme = 'https';
  let host: string;
  let path: string;
  if (/^[a-z][a-z+]*:\/\//i.test(url)) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    const web = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    if (!web && parsed.protocol !== 'ssh:') return undefined;
    if (web) scheme = parsed.protocol.slice(0, -1);
    // An SSH port says nothing about the web server.
    host = web ? parsed.host : parsed.hostname;
    path = safeDecode(parsed.pathname);
  } else {
    const scp = /^(?:[^@/]+@)?([^:/\\]{2,}):(?!\\)(.+)$/.exec(url);
    if (!scp) return undefined;
    [, host, path] = scp;
  }
  host = host.toLowerCase();
  path = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
  const kind = kindOf(host, hosts);
  return kind && path.includes('/') ? { kind, host, origin: `${scheme}://${host}`, path } : undefined;
}

function kindOf(host: string, hosts: Readonly<Record<string, string>>): ForgeKind | undefined {
  const configured = hosts[host];
  if (configured !== undefined) return configured === 'gitlab' ? configured : undefined;
  if (host === 'github.com') return 'github';
  return host.split('.').some((part) => part.includes('gitlab')) ? 'gitlab' : undefined;
}

function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
