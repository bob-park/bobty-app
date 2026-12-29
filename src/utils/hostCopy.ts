// Type-only import: erased at runtime, so node --test needs no alias resolution.
import type { Host } from '@/domain/vault/apis/hosts.dto';

const OCTET = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)';
const IPV4 = new RegExp(`^(?:${OCTET}\\.){3}${OCTET}$`);

/** Where the last number of an IPv4 address is: a server next to it often differs only there. */
export function lastOctet(address: string): [start: number, end: number] | undefined {
  return IPV4.test(address) ? [address.lastIndexOf('.') + 1, address.length] : undefined;
}

/** Empty when the server is named by its address: then the new address becomes the name. */
export function nameForCopy(host: Pick<Host, 'name' | 'address'>, copyName: (name: string) => string): string {
  return host.name === host.address ? '' : copyName(host.name);
}
