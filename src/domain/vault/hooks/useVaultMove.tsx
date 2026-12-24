import { useEffect, useRef, useState } from 'react';

import { useGroupSave, useGroups } from '@/domain/vault/queries/groups';
import { useHostSave, useHosts } from '@/domain/vault/queries/hosts';
import Icon from '@/shared/components/icons/Icon';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import type { Moving } from '@/utils/folderTree';
import { canMoveTo, movedHost } from '@/utils/folderTree';
import { isMac } from '@/utils/platform';
import { startPointerDrag } from '@/utils/pointerDrag';

/** A closed folder in the tree opens when the pointer rests on it this long. */
const HOLD = 600;
/** What can be moved: an element with one of these holds the id. */
const SOURCE = '[data-move-host], [data-move-folder]';
/** Dashed, unlike the outline of the focus. */
export const DROP_OUTLINE = 'outline-primary outline-2 -outline-offset-2 outline-dashed';

interface Item {
  kind: Moving['kind'];
  id: string;
}

/** Empty for the top level. */
interface Target {
  id?: string;
}

interface Drag {
  item: Item;
  /** Only a place that takes the item. */
  over?: Target;
  at: { x: number; y: number };
}

interface VaultMoveOptions {
  /** On the right; where "Move here" moves to. */
  openFolder?: string;
  /** The server in the editor. */
  editedId?: string;
  /** Asks before losing unsaved edits. */
  onLeave: (go: () => void) => void;
  onCloseEditor: () => void;
  /** The pointer rests on a closed folder in the tree. */
  onHold: (id: string) => void;
}

function itemAt(element?: Element): Item | undefined {
  const { moveHost, moveFolder } = element?.closest<HTMLElement>(SOURCE)?.dataset ?? {};

  if (moveHost) {
    return { kind: 'host', id: moveHost };
  }

  return moveFolder ? { kind: 'folder', id: moveFolder } : undefined;
}

/** The click that ends a drag, also a cancelled one, must not open or connect anything. */
function swallowClick() {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  // Enter and Space also click, with 0 here.
  const swallow = (e: MouseEvent) => e.detail > 0 && e.stopPropagation();

  window.addEventListener('click', swallow, options);
  window.addEventListener('dblclick', swallow, options);
  window.addEventListener('pointerdown', () => listeners.abort(), options);
}

/** Keys and clipboard events belong to a dialog or list while one is open. */
const isCovered = () => !!document.querySelector('dialog[open], [popover]:popover-open:not([role="tooltip"])');

/**
 * Moves servers and folders, one at a time: by dragging, or with cut and paste. A source has
 * `data-move-host` or `data-move-folder`, a target `data-drop`, empty for the top level.
 */
export default function useVaultMove({ openFolder, editedId, onLeave, onCloseEditor, onHold }: VaultMoveOptions) {
  // ref
  const label = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  /** A drag and a question outlive a render, and a sync may change everything meanwhile. */
  const latest = useRef<{
    accepts: (item: Item, target?: string) => boolean;
    save: (item: Item, target?: string) => void;
    move: (item: Item, target?: string) => void;
    hold: (id: string) => void;
  }>(undefined);

  // state
  const [drag, setDrag] = useState<Drag>();
  const [cut, setCut] = useState<Item>();
  const [moved, setMoved] = useState<{ name: string; target?: string }>();

  // store
  const isShown = useStore((s) => s.activeTab === 'vault' && s.vaultSection === 'servers');

  // hooks
  const { t } = useI18n();

  // queries
  const { hosts } = useHosts();
  const { groups } = useGroups();
  const { saveHost, isLoading: isSavingHost } = useHostSave({
    onSuccess: ({ id, name, groupId }) => {
      if (id === editedId) {
        onCloseEditor();
      }

      handleMoved(id, name, groupId);
    },
  });
  const { saveGroup, isLoading: isSavingGroup } = useGroupSave({
    onSuccess: ({ id, name, parentId }) => handleMoved(id, name, parentId),
  });

  // useEffect
  useEffect(() => {
    latest.current = { accepts, save, move: handleMove, hold: onHold };
  });

  useEffect(() => {
    if (!isShown) {
      return;
    }

    const listeners = new AbortController();
    const { signal } = listeners;
    /** The name of what was cut. */
    const handleCut = () => {
      const item = itemAt(document.activeElement ?? undefined);
      const moving = find(item);

      if (!moving || isCovered()) {
        return undefined;
      }

      setMoved(undefined);
      setCut(item);

      return moving.kind === 'host' ? moving.host.name : moving.folder.name;
    };
    const handlePaste = (e: Event) => {
      if (cut && cutItem && !isCovered() && !document.activeElement?.matches('input, textarea, select')) {
        e.preventDefault();
        handleMove(cut, here);
      }
    };

    document.addEventListener(
      'keydown',
      (e) => {
        const isCommand = (isMac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey;

        if (e.isComposing || e.defaultPrevented) {
          return;
        }

        if (isCommand && e.code === 'KeyX') {
          if (handleCut() !== undefined) {
            e.preventDefault();
          }
        } else if (isCommand && e.code === 'KeyV') {
          handlePaste(e);
        } else if (e.key === 'Escape' && !isCovered() && !(e.target as Element).closest('form, [role="dialog"]')) {
          // In a form Escape closes the form.
          handleUncut();
        }
      },
      { signal },
    );
    // On macOS the Edit menu takes ⌘X and ⌘V before the page gets a key, and sends these.
    document.addEventListener(
      'cut',
      (e) => {
        const name = handleCut();

        if (name !== undefined) {
          // Without this WebKit beeps, as nothing is selected. It empties the clipboard, so the name goes there.
          e.preventDefault();
          e.clipboardData?.setData('text/plain', name);
        }
      },
      { signal },
    );
    document.addEventListener('paste', handlePaste, { signal });

    return () => listeners.abort();
  });

  // handle
  const find = (item?: Item): Moving | undefined => {
    const host = item?.kind === 'host' && hosts.find((h) => h.id === item.id);
    const folder = item?.kind === 'folder' && groups.find((g) => g.id === item.id);

    return host ? { kind: 'host', host } : folder ? { kind: 'folder', folder } : undefined;
  };
  const accepts = (item: Item, target?: string) => {
    const moving = find(item);

    return !!moving && canMoveTo(groups, moving, target);
  };
  const save = (item: Item, target?: string) => {
    const moving = find(item);

    if (!moving || !accepts(item, target) || isSavingHost || isSavingGroup) {
      return;
    }

    if (moving.kind === 'host') {
      saveHost(movedHost(moving.host, target));
    } else {
      saveGroup({ ...moving.folder, parentId: target });
    }
  };
  const handleMove = (item: Item, target?: string) => {
    if (!accepts(item, target)) {
      return;
    }

    // The editor closes once the move is saved: its form would be out of date. After an error it stays.
    if (item.id === editedId) {
      onLeave(() => latest.current?.save(item, target));
    } else {
      save(item, target);
    }
  };
  const handleUncut = () => {
    // The bar goes, and the focus with it.
    if (bar.current?.contains(document.activeElement)) {
      document.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
    }

    setCut(undefined);
  };
  const handleMoved = (id: string, name: string, parentId?: string) => {
    setMoved({ name, target: groups.find((g) => g.id === parentId)?.name });

    if (id === cut?.id) {
      handleUncut();
    }
  };

  const handlePointerDown = (down: React.PointerEvent) => {
    const element = down.target as HTMLElement;
    const item = itemAt(element);

    if (down.button !== 0 || !item || element.closest('[data-no-drag]')) {
      return;
    }

    const at = { x: down.clientX, y: down.clientY };
    const listeners = new AbortController();
    let isDragging = false;
    let over: Target | undefined;
    let place: HTMLElement | undefined;
    let hold: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      const previous = place;

      place = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-drop]') ?? undefined;

      const id = place?.dataset.drop || undefined;

      over = place && latest.current?.accepts(item, id) ? { id } : undefined;

      if (place !== previous) {
        clearTimeout(hold);

        if (id && id !== item.id && place?.getAttribute('aria-expanded') === 'false') {
          hold = setTimeout(() => latest.current?.hold(id), HOLD);
        }
      }

      // Not a render for every step of the pointer.
      if (label.current) {
        Object.assign(label.current.style, { left: `${at.x + 12}px`, top: `${at.y + 12}px` });
      }

      setDrag((prev) =>
        prev && !prev.over === !over && prev.over?.id === over?.id ? prev : { item, over, at: { ...at } },
      );
    };

    startPointerDrag(down, {
      onMove: (e) => {
        Object.assign(at, { x: e.clientX, y: e.clientY });

        if (!isDragging) {
          isDragging = true;
          // The wheel moves the places under a pointer that rests.
          window.addEventListener('scroll', update, { capture: true, signal: listeners.signal });
        }

        update();
      },
      onDrop: () => {
        if (over) {
          latest.current?.move(item, over.id);
        }
      },
      onEnd: () => {
        clearTimeout(hold);
        listeners.abort();
        setDrag(undefined);

        if (isDragging) {
          swallowClick();
        }
      },
    });
  };

  const here = groups.some((g) => g.id === openFolder) ? openFolder : undefined;
  const cutItem = find(cut);
  const dragged = find(drag?.item);
  const nameOf = (moving: Moving) => (moving.kind === 'host' ? moving.host.name : moving.folder.name);

  return {
    /** For the elements around sources. */
    handlePointerDown,
    isDragging: !!drag,
    /** The place an item is dragged over, if it takes it. */
    over: drag?.over,
    /** For a target that can't be opened by resting on it. */
    dropClass: (id?: string) => {
      if (!drag) {
        return undefined;
      }

      return drag.over && drag.over.id === id
        ? DROP_OUTLINE
        : // Without it a refused place would still show its hover style.
          !accepts(drag.item, id) && 'pointer-events-none';
    },
    dragLabel: drag && dragged && (
      <span
        ref={label}
        className="bg-primary text-primary-content pointer-events-none fixed z-20 flex max-w-75 items-center gap-1.5 rounded-lg px-2 py-1 text-xs"
        style={{ left: drag.at.x + 12, top: drag.at.y + 12 }}
      >
        <Icon name={dragged.kind === 'host' ? 'server' : 'folder'} />
        <span className="truncate">{nameOf(dragged)}</span>
        {drag.over && <b className="flex-none font-semibold">· {t.vault.moveHere}</b>}
      </span>
    ),
    status: (
      <div role="status" className="flex-none">
        {cut && cutItem && (
          <div
            ref={bar}
            className="bg-subtle mx-3 my-1 flex flex-wrap items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3"
          >
            <span className="min-w-40 flex-1 break-words">{t.vault.moving(nameOf(cutItem))}</span>
            <Button disabled={!accepts(cut, here)} onClick={() => handleMove(cut, here)}>
              {t.vault.moveHere}
            </Button>
            <Button variant="ghost" onClick={handleUncut}>
              {t.common.cancel}
            </Button>
          </div>
        )}
        {moved && <span className="sr-only">{t.vault.moved(moved.name, moved.target)}</span>}
      </div>
    ),
  };
}
