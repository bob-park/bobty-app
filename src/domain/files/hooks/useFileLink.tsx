import { useEffect, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { closeFiles, openFiles } from '@/domain/files/apis/files';
import type { Prompt, SessionEvent } from '@/domain/ssh/apis/terminal.dto';
import type { AppError } from '@/shared/api/common.dto';
import { useStore } from '@/shared/store/rootStore';
import type { PaneStatus } from '@/utils/workspace';

interface Link {
  hostId?: string;
  status: PaneStatus;
  code?: string;
  prompt?: { promptId: number; prompt: Prompt };
}

/** The file connection of one server, open as long as the server is chosen. */
export default function useFileLink(hostId?: string) {
  // state
  const [link, setLink] = useState<Link>();
  const [attempt, setAttempt] = useState(0);

  // store
  const showError = useStore((s) => s.showError);

  // hooks
  const queryClient = useQueryClient();

  // useEffect
  useEffect(() => {
    if (!hostId) {
      return;
    }

    let isDone = false;
    let viewId: number | undefined;
    // A new host key may have been trusted, also when the login failed afterwards.
    const settle = (status: PaneStatus, code?: string) => {
      setLink({ hostId, status, code });
      void queryClient.invalidateQueries({ queryKey: ['vault', 'knownHosts'] });
    };
    const handleEvent = (event: SessionEvent) => {
      if (isDone) {
        return;
      }

      switch (event.type) {
        case 'connecting':
        case 'step':
          break;
        case 'prompt':
          setLink({ hostId, status: 'connecting', prompt: event });
          break;
        case 'connected':
          settle('connected');
          break;
        case 'closed':
          settle('closed', event.code);
          break;
      }
    };

    setLink({ hostId, status: 'connecting' });
    openFiles(hostId, handleEvent).then(
      (id) => {
        viewId = id;

        if (isDone) {
          void closeFiles(id);
        }
      },
      (error: AppError) => {
        if (isDone) {
          return;
        }

        settle('closed', error.code);

        // The banner offers a way out.
        if (error.code === 'SECRET_UNREADABLE') {
          showError(error);
        }
      },
    );

    return () => {
      isDone = true;

      if (viewId !== undefined) {
        void closeFiles(viewId);
      }
    };
  }, [hostId, attempt, queryClient, showError]);

  // handle
  // Until the effect has run, the state is still about the previous server.
  const current: Link = link && link.hostId === hostId ? link : { status: 'connecting' };

  return {
    status: hostId ? current.status : undefined,
    code: current.code,
    prompt: current.prompt,
    clearPrompt: () => setLink({ hostId, status: 'connecting' }),
    reconnect: () => setAttempt((n) => n + 1),
  };
}
