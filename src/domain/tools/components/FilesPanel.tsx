import { getDownloadsFolder, pickUploadFiles } from '@/domain/files/apis/files';
import FilePane from '@/domain/files/components/FilePane';
import useFileLink from '@/domain/files/hooks/useFileLink';
import useFilePane from '@/domain/files/hooks/useFilePane';
import useFinderDrop from '@/domain/files/hooks/useFinderDrop';
import { useTransferStart } from '@/domain/files/queries/transfers';
import PaneClosed from '@/domain/ssh/components/PaneClosed';
import PromptDialog from '@/domain/ssh/components/PromptDialog';
import ToolPanel from '@/domain/tools/components/ToolPanel';
import type { ToolPanelProps } from '@/domain/tools/components/ToolSidebar';
import { useHosts } from '@/domain/vault/queries/hosts';
import type { AppError } from '@/shared/api/common.dto';
import IconButton from '@/shared/components/icons/IconButton';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import { isEdited } from '@/utils/workspace';

export default function FilesPanel(props: ToolPanelProps) {
  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();

  // The file connection is a login of its own: none before the terminal has one.
  if (props.sessionId === undefined) {
    return <ToolPanel title={t.tools.files} isConnected={false} />;
  }

  // It would go to the new address, next to a terminal on the old one.
  if (
    isEdited(
      props.pane,
      hosts.find((h) => h.id === props.pane.hostId),
    )
  ) {
    return (
      <ToolPanel title={t.tools.files} isConnected>
        <p className="text-muted m-auto p-6 text-center">{t.tools.serverEdited}</p>
      </ToolPanel>
    );
  }

  return <ServerFiles hostId={props.pane.hostId} />;
}

/** One pane of the SFTP tab, narrow. */
function ServerFiles({ hostId }: { hostId: string }) {
  // store
  const showTool = useStore((s) => s.showTool);
  const showError = useStore((s) => s.showError);

  // hooks
  const { t } = useI18n();
  const link = useFileLink(hostId);
  const pane = useFilePane('panel', hostId, link.status === 'connected');

  // queries
  const { hosts } = useHosts();
  const { startTransfer } = useTransferStart();

  // handle
  const name = hosts.find((h) => h.id === hostId)?.name ?? t.terminal.deletedHost;
  const folder = pane.folder?.path;
  const upload = (sources: string[]) => {
    if (folder && sources.length) {
      startTransfer({ hostId, direction: 'upload', sources, folder });
    }
  };
  const handleUpload = () => {
    pickUploadFiles().then(
      (sources) => upload(sources ?? []),
      (error: AppError) => showError(error),
    );
  };
  const handleDownload = () => {
    const sources = pane.selection.paths;

    getDownloadsFolder().then(
      (downloads) => startTransfer({ hostId, direction: 'download', sources, folder: downloads }),
      (error: AppError) => showError(error),
    );
  };

  useFinderDrop('panel', !!folder, upload);

  let notice: React.ReactNode;

  if (link.status === 'connecting') {
    notice = (
      <div className="relative min-h-0 flex-1">
        {link.prompt ? (
          <PromptDialog key={link.prompt.promptId} {...link.prompt} autoFocus onAnswered={link.clearPrompt} />
        ) : (
          <p role="status" className="text-muted grid h-full place-items-center p-6 text-center">
            {t.terminal.connecting(name)}
          </p>
        )}
      </div>
    );
  } else if (link.status === 'closed') {
    notice = (
      <div className="mt-auto">
        <PaneClosed code={link.code} onReconnect={link.reconnect} onClose={() => showTool('stats')} />
      </div>
    );
  }

  return (
    <FilePane
      compact
      side="panel"
      label={t.tools.files}
      title={<h2 className="truncate">{t.tools.files}</h2>}
      actions={
        <>
          <IconButton icon="upload" label={t.files.uploadFiles} disabled={!folder} onClick={handleUpload} />
          <IconButton
            icon="download"
            label={t.files.downloadHere}
            tip={pane.selection.paths.length ? undefined : t.files.chooseFirst}
            disabled={!folder || !pane.selection.paths.length}
            onClick={handleDownload}
          />
        </>
      }
      pane={pane}
    >
      {notice}
    </FilePane>
  );
}
