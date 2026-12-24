export const DOCKER_KINDS = ['containers', 'images', 'volumes', 'networks'] as const;

export type DockerKind = (typeof DOCKER_KINDS)[number];

/** One row of any list. */
export interface DockerItem {
  id: string;
  name: string;
  /** A container's image, an image's size, or the driver. */
  detail: string;
  /** Empty except for containers, e.g. "running" and "Up 3 days". */
  state: string;
  status: string;
  ports: number[];
}

export type DockerAction =
  { type: 'start' | 'stop' | 'restart' | 'pause' | 'unpause' } | { type: 'remove'; kind: DockerKind };
