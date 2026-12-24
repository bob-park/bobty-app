/** `3000` or `3000:8080`: the number here, then the one on the server. */
export function parsePort(text: string): { local?: number; remote: number } | undefined {
  const match = /^\s*(?:(\d{1,5})\s*:\s*)?(\d{1,5})\s*$/.exec(text);

  if (!match) {
    return undefined;
  }

  const [local, remote] = [match[1] === undefined ? undefined : Number(match[1]), Number(match[2])];
  const isPort = (n: number) => n >= 1 && n <= 65535;

  if (!isPort(remote) || (local !== undefined && !isPort(local))) {
    return undefined;
  }

  return local === undefined ? { remote } : { local, remote };
}

/** Numbers that usually answer a browser. */
export function isWebPort(port: number) {
  return (
    [80, 443, 4200, 5000, 5173, 9000].includes(port) || (port >= 3000 && port < 4000) || (port >= 8000 && port < 9000)
  );
}
