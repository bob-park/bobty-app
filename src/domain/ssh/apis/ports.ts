import type { PortInfo } from '@/domain/ssh/apis/ports.dto';
import call from '@/shared/api';

export async function getPorts() {
  return call<PortInfo[]>('get_ports');
}

/** Without a `local` number: the same one, or the next that is free. */
export async function addPort(port: { sessionId: number; local?: number; remote: number }) {
  return call<void>('add_port', port);
}

export async function removePort(id: number) {
  return call<void>('remove_port', { id });
}

/** In the browser. */
export async function openPort(id: number) {
  return call<void>('open_port', { id });
}
