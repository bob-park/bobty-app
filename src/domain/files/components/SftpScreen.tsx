import FilePane from '@/domain/files/components/FilePane';
import HistoryPanel from '@/domain/files/components/HistoryPanel';
import HostChooser from '@/domain/files/components/HostChooser';
import useFileLink from '@/domain/files/hooks/useFileLink';
import type { FilePaneState } from '@/domain/files/hooks/useFilePane';
import useFilePane from '@/domain/files/hooks/useFilePane';
import useFinderDrop from '@/domain/files/hooks/useFinderDrop';
import { useTransferStart } from '@/domain/files/queries/transfers';
import PaneClosed from '@/domain/ssh/components/PaneClosed';
import PromptDialog from '@/domain/ssh/components/PromptDialog';
import HostIcon from '@/domain/vault/components/HostIcon';
import { useHosts } from '@/domain/vault/queries/hosts';
import Icon from '@/shared/components/icons/Icon';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

/** This computer on the left, a server on the right. Stays mounted, like the vault. */
export default function SftpScreen({ isVisible }: { isVisible: boolean }) {
  // store
  const chosen = useStore((s) => s.sftpHostId);
  const drag = useStore((s) => s.fileDrag);
  const wantsToChoose = useStore((s) => s.isChoosingSftpHost);
  const setChoosing = useStore((s) => s.setChoosingSftpHost);
  const chooseSftpHost = useStore((s) => s.chooseSftpHost);
  const isHistoryOpen = useStore((s) => s.isHistoryOpen);

  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();
  const { startTransfer } = useTransferStart();

  // handle
  const host = hosts.find((h) => h.id === chosen);
  const isChoosing = !host || wantsToChoose;
  const link = useFileLink(host?.id);
  const local = useFilePane('local', undefined, true);
  const remote = useFilePane('remote', host?.id, !!host && link.status === 'connected');
  const send = (from: FilePaneState, to: FilePaneState, sources = from.selection.paths) => {
    if (host && !isChoosing && to.folder?.path) {
      startTransfer({
        hostId: host.id,
        direction: from === local ? 'upload' : 'download',
        sources,
        folder: to.folder.path,
      });
    }
  };
  const canSend = (from: FilePaneState, to: FilePaneState) =>
    !isChoosing && !!from.folder?.path && !!to.folder?.path && from.selection.paths.length > 0;
  /** Why an arrow is off. */
  const whyNot = (from: FilePaneState, to: FilePaneState, choose: string) =>
    canSend(from, to) ? undefined : remote.folder && !isChoosing ? choose : t.files.chooseServerFirst;

  useFinderDrop('remote', isVisible && !isChoosing && !!remote.folder, (sources) => send(local, remote, sources));

  let notice: React.ReactNode;

  if (isChoosing) {
    notice = <HostChooser current={host} isVisible={isVisible} onBack={host && (() => setChoosing(false))} />;
  } else if (link.status === 'connecting') {
    notice = (
      <div className="relative min-h-0 flex-1">
        {link.prompt ? (
          <PromptDialog
            key={link.prompt.promptId}
            {...link.prompt}
            autoFocus={isVisible}
            onAnswered={link.clearPrompt}
          />
        ) : (
          <p role="status" className="text-muted grid h-full place-items-center p-6 text-center">
            {t.terminal.connecting(host.name)}
          </p>
        )}
      </div>
    );
  } else if (link.status === 'closed') {
    notice = (
      <div className="mt-auto">
        <PaneClosed code={link.code} onReconnect={link.reconnect} onClose={() => chooseSftpHost(undefined)} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2 px-2 pb-2">
      <div className="flex min-h-0 flex-1 gap-1">
        <FilePane
          side="local"
          label={t.files.computer}
          title={
            <>
              <Icon name="computer" />
              <span className="truncate">{t.files.computer}</span>
            </>
          }
          pane={local}
          onDragOut={(sources) => send(local, remote, sources)}
        />
        <div className="flex flex-none flex-col justify-center gap-2">
          <IconButton
            icon="right"
            label={t.files.upload}
            tip={whyNot(local, remote, t.files.chooseToUpload)}
            disabled={!canSend(local, remote)}
            onClick={() => send(local, remote)}
          />
          <IconButton
            icon="left"
            label={t.files.download}
            tip={whyNot(remote, local, t.files.chooseToDownload)}
            disabled={!canSend(remote, local)}
            onClick={() => send(remote, local)}
          />
        </div>
        <FilePane
          side="remote"
          label={host?.name ?? t.files.server}
          title={
            isChoosing ? (
              <>
                {host && <IconButton icon="back" label={t.files.backToFiles} onClick={() => setChoosing(false)} />}
                <h2 className="truncate">{t.files.chooseServer}</h2>
              </>
            ) : (
              <button
                type="button"
                // Takes the focus from the list of servers, which has just closed.
                autoFocus
                aria-label={t.files.changeServer(host.name)}
                className="hover:bg-subtle -ml-1.5 flex h-7.5 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1.5"
                onClick={() => setChoosing(true)}
              >
                <HostIcon os={host.os} />
                <span className="truncate">{host.name}</span>
                <span className="text-muted">
                  <Icon name="down" />
                </span>
              </button>
            )
          }
          actions={
            !isChoosing && (
              <IconButton icon="disconnect" label={t.files.disconnect} onClick={() => chooseSftpHost(undefined)} />
            )
          }
          pane={remote}
          onDragOut={(sources) => send(remote, local, sources)}
        >
          {notice}
        </FilePane>
        {isHistoryOpen && (
          <HistoryPanel
            connectedHostId={!isChoosing && link.status === 'connected' ? host.id : undefined}
            onRetry={({ hostId, direction, source, folder }) =>
              startTransfer({ hostId, direction, sources: [source], folder })
            }
          />
        )}
      </div>
      {drag?.at && (
        <span
          className="bg-primary text-primary-content pointer-events-none fixed z-20 rounded-lg px-2 py-1 text-xs"
          style={{ left: drag.at.x + 12, top: drag.at.y + 12 }}
        >
          {t.files.items(drag.count)}
        </span>
      )}
    </div>
  );
}
