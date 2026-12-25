import { useEffect, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { ackTerminal, closeTerminal, openTerminal, resizeTerminal, writeTerminal } from '@/domain/ssh/apis/terminal';
import type { ConnectStep, Prompt, SessionEvent } from '@/domain/ssh/apis/terminal.dto';
import { terminals } from '@/domain/ssh/hooks/terminals';
import type { Host } from '@/domain/vault/apis/hosts.dto';
import type { AppError } from '@/shared/api/common.dto';
import { useStore } from '@/shared/store/rootStore';
import { createAckBatcher } from '@/utils/ackBatch';
import { createHangulInput, isHangulKeyDown, replacedText } from '@/utils/hangulInput';
import { isMac } from '@/utils/platform';
import { createInputQueue, endedByUser, macArrowInput, runInput } from '@/utils/terminalInput';
import { serverOf } from '@/utils/workspace';

import { FitAddon } from '@xterm/addon-fit';
import type { ITheme } from '@xterm/xterm';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';

const COLORS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const;

/** The `--term-*` tokens of the current theme (globals.css). */
function readTheme(): ITheme {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(`--term-${name}`).trim();
  const theme: ITheme = {
    foreground: token('foreground'),
    background: token('background'),
    cursor: token('foreground'),
    cursorAccent: token('background'),
    selectionBackground: token('selection'),
  };

  for (const color of COLORS) {
    theme[color] = token(color);
    theme[`bright${color[0].toUpperCase()}${color.slice(1)}` as keyof ITheme & `bright${string}`] = token(
      `bright-${color}`,
    );
  }

  return theme;
}

/** One terminal and its session. Both live as long as the pane component. */
export default function useTerminal(paneId: string, hostId: string) {
  // ref
  const containerRef = useRef<HTMLDivElement>(null);

  // state
  const [prompt, setPrompt] = useState<{ promptId: number; prompt: Prompt }>();
  const [attempt, setAttempt] = useState(0);
  const [terminal, setTerminal] = useState<Terminal>();
  const [step, setStep] = useState<ConnectStep>('tcp');
  const [wasConnected, setWasConnected] = useState(false);

  // store
  const updatePane = useStore((s) => s.updatePane);
  const closePane = useStore((s) => s.closePane);
  const showError = useStore((s) => s.showError);

  // hooks
  const queryClient = useQueryClient();

  // useEffect
  useEffect(() => {
    const container = containerRef.current!;
    const term = new Terminal({
      scrollback: 10_000,
      fontFamily: 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, "MesloLGS NF", monospace',
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      theme: readTheme(),
    });
    const fit = new FitAddon();

    term.loadAddon(fit);
    term.open(container);
    fit.fit();

    // What macOS WebKit needs: its text field keys for the shell, and hangul, which arrives without
    // composition events.
    let isOwn = false;
    let before = '';
    const hangul = createHangulInput((text) => {
      isOwn = true;
      term.input(text);
      isOwn = false;
    });
    const handleBeforeInput = () => {
      before = term.textarea?.value ?? '';
    };
    // Above the textarea, so that xterm.js does not also send what this took.
    const handleInput = (e: Event) => {
      const { inputType, data, isComposing } = e as InputEvent;

      if (
        !isComposing &&
        data &&
        hangul.input(inputType, data, replacedText(before, term.textarea?.value ?? '', data))
      ) {
        e.stopPropagation();
      }
    };

    if (isMac) {
      container.addEventListener('beforeinput', handleBeforeInput, true);
      container.addEventListener('input', handleInput, true);
      term.onData(() => {
        if (!isOwn) {
          hangul.commit();
        }
      });
      term.attachCustomKeyEventHandler((e) => {
        if (e.type === 'keydown' && isHangulKeyDown(e)) {
          return false;
        }

        const input = macArrowInput(e);

        if (input === undefined) {
          return true;
        }

        if (e.type === 'keydown') {
          e.preventDefault();
          term.input(input);
        }

        return false;
      });
    }

    let frame = 0;
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fit.fit());
    });
    const theme = new MutationObserver(() => {
      term.options.theme = readTheme();
    });

    resize.observe(container);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    terminals.set(paneId, {
      clear: () => term.clear(),
      selection: () => term.getSelection(),
      paste: (text) => term.paste(text),
      run: (command) => term.input(runInput(command, term.modes.bracketedPasteMode)),
      focus: () => term.focus(),
    });
    setTerminal(term);

    return () => {
      container.removeEventListener('beforeinput', handleBeforeInput, true);
      container.removeEventListener('input', handleInput, true);
      cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
      terminals.delete(paneId);
      term.dispose();
    };
  }, [paneId]);

  useEffect(() => {
    if (!terminal) {
      return;
    }

    let isDone = false;
    let sessionId: number | undefined;
    let typedAt: number | undefined;
    // Output can arrive before `openTerminal` returns the id to ack it with.
    let early = 0;
    const batch = createAckBatcher((bytes) => {
      void ackTerminal(sessionId!, bytes);
    });
    const ack = (bytes: number) => {
      if (sessionId === undefined) {
        early += bytes;
      } else {
        batch(bytes);
      }
    };
    const size = { cols: terminal.cols, rows: terminal.rows };
    const send = createInputQueue(async (text) => writeTerminal(sessionId!, text));
    // A new host key may have been trusted, also when the login failed afterwards.
    const refreshKnownHosts = () => {
      void queryClient.invalidateQueries({ queryKey: ['vault', 'knownHosts'] });
    };
    const handleClosed = (code?: string) => {
      setPrompt(undefined);
      refreshKnownHosts();

      if (endedByUser(code, typedAt, Date.now())) {
        closePane(paneId);

        return;
      }

      updatePane(paneId, { status: 'closed', code, sessionId: undefined });
    };
    const handleEvent = (event: SessionEvent) => {
      if (isDone) {
        return;
      }

      switch (event.type) {
        case 'connecting':
          break;
        case 'step':
          setStep(event.step);
          break;
        case 'prompt':
          setPrompt(event);
          break;
        case 'connected':
          setPrompt(undefined);
          setWasConnected(true);
          updatePane(paneId, { status: 'connected' });
          refreshKnownHosts();
          break;
        case 'closed':
          handleClosed(event.code);
          break;
      }
    };
    const input = terminal.onData((text) => {
      if (sessionId !== undefined) {
        typedAt = Date.now();
        void send(text);
      }
    });
    const resized = terminal.onResize(({ cols, rows }) => {
      if (sessionId !== undefined) {
        resizeTerminal(sessionId, cols, rows).catch(() => undefined);
      }
    });

    const host = queryClient.getQueryData<Host[]>(['vault', 'hosts'])?.find((h) => h.id === hostId);

    updatePane(paneId, {
      status: 'connecting',
      code: undefined,
      sessionId: undefined,
      server: host && serverOf(host),
    });
    openTerminal({
      hostId,
      task: useStore.getState().panes[paneId]?.task,
      ...size,
      onData: (data) => {
        if (!isDone) {
          terminal.write(data, () => ack(data.length));
        }
      },
      onEvent: handleEvent,
    }).then(
      (id) => {
        if (isDone) {
          void closeTerminal(id);

          return;
        }

        sessionId = id;
        updatePane(paneId, { sessionId: id });
        ack(early);

        // Resized while opening.
        if (terminal.cols !== size.cols || terminal.rows !== size.rows) {
          resizeTerminal(id, terminal.cols, terminal.rows).catch(() => undefined);
        }
      },
      (error: AppError) => {
        if (isDone) {
          return;
        }

        handleClosed(error.code);

        // The banner offers a way out.
        if (error.code === 'SECRET_UNREADABLE') {
          showError(error);
        }
      },
    );

    return () => {
      isDone = true;
      input.dispose();
      resized.dispose();

      if (sessionId !== undefined) {
        void closeTerminal(sessionId);
      }
    };
  }, [terminal, attempt, paneId, hostId, updatePane, closePane, showError, queryClient]);

  // handle
  const handleReconnect = () => {
    if (terminal) {
      // Keep the old output. Leave what the lost program had switched on: its alternate screen (only
      // if active, since leaving also moves the cursor), mouse reporting, modes and colors.
      const leave = terminal.buffer.active.type === 'alternate' ? '\x1b[?1049l' : '';

      terminal.write(`${leave}\x1b[?1000;1002;1003;1006l\x1b[!p\x1b[0m\r\n`);
      terminal.focus();
    }

    setStep('tcp');
    setAttempt((n) => n + 1);
  };

  return {
    containerRef,
    prompt,
    step,
    wasConnected,
    clearPrompt: () => setPrompt(undefined),
    reconnect: handleReconnect,
  };
}
