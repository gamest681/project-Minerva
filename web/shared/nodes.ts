export const NODE_PORTS = [3001, 3002, 3003] as const;
export type NodePort = (typeof NODE_PORTS)[number];

export function isNodePort(value: number): value is NodePort {
  return (NODE_PORTS as readonly number[]).includes(value);
}

/** Local demo API host. The browser talks to each published node port. */
export function nodeUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/**
 * API URL for one node.
 * `base` is a same-origin prefix such as `/nodes` when one public server proxies the nodes.
 * An empty base keeps the local demo host.
 */
export function nodeApiUrl(port: number, base?: string): string {
  if (typeof base === 'string' && base.length > 0) {
    return `${base.replace(/\/$/, '')}/${port}`;
  }
  return nodeUrl(port);
}

export const DEMO_BANNER = 'Minerva test network demo. Test coins only. Not real money.';
