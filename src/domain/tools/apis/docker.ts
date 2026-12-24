import type { DockerAction, DockerItem, DockerKind } from '@/domain/tools/apis/docker.dto';
import call from '@/shared/api';

export async function getDocker(sessionId: number, kind: DockerKind) {
  return call<DockerItem[]>('get_docker', { sessionId, kind });
}

export async function runDocker({ sessionId, action, id }: { sessionId: number; action: DockerAction; id: string }) {
  return call<void>('run_docker', { sessionId, action, id });
}
