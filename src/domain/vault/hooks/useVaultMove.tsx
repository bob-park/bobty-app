import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useGroupSave, useGroups } from '@/domain/vault/queries/groups';
import { useHostSave, useHosts } from '@/domain/vault/queries/hosts';
import Button from '@/shared/components/settings/Button';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';
import type { Moving } from '@/utils/folderTree';
import { canMoveTo, movedHost } from '@/utils/folderTree';
import { isMac } from '@/utils/platform';
import { startPointerDrag, swallowClick } from '@/utils/pointerDrag';

import { createPortal } from 'react-dom';

/** A closed folder in the tree opens when the pointer rests on it this long. */
const HOLD = 600;
/** What can be moved: an element with one of these holds the id. */
export const SOURCE = '[data-move-host], [data-move-folder]';
/** Where the focus goes when it was lost with the bar or a question, the first one on screen. */
const FALLBACK = '[role="treeitem"][tabindex="0"], [data-host-list] button';
/** Dashed, unlike the outline of the focus. */
export const DROP_OUTLINE = 'outline-primary outline-2 -outline-offset-2 outline-dashed';

export interface Item {
  kind: Moving['kind'];
  id: string;
}

/** Empty for the top level. */
interface Target {
  id?: string;
}

interface Point {
  x: number;
  y: number;
}

/** How the dragged element looks. */
interface Shape {
  /** A copy of it, so it is right in every view. */
  copy: Node;
  width: number;
  radius: string;
  /** From its top left corner to the pointer. */
  grip: Point;
}

interface Drag {
  item: Item;
  /** Only a place that takes the item. */
  over?: Target;
  shape: Shape;
  /** Its top left corner. */
  at: Point;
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

/** The server or folder an element belongs to. */
export function itemAt(element?: Element): Item | undefined {
  const { moveHost, moveFolder } = element?.closest<HTMLElement>(SOURCE)?.dataset ?? {};

  if (moveHost) {
    return { kind: 'host', id: moveHost };
  }

  return moveFolder ? { kind: 'folder', id: moveFolder } : undefined;
}

/** What lies at a point, under the shield of a drag. */
const under = (x: number, y: number) =>
  document.elementsFromPoint(x, y).find((element) => !element.matches('[data-drag-shield]'));

/** Keys and clipboard events belong to a dialog or list while one is open. */
const isCovered = () => !!document.querySelector('dialog[open], [popover]:popover-open:not([role="tooltip"])');

/**
 * Moves servers and folders, one at a time: by dragging, or with cut and paste. A source has
 * `data-move-host` or `data-move-folder`, a target `data-drop`, empty for the top level.
 */
export default function useVaultMove({ openFolder, editedId, onLeave, onCloseEditor, onHold }: VaultMoveOptions) {
  // ref
  const ghost = useRef<HTMLDivElement>(null);
  const hadCut = useRef(false);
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
    if (hadCut.current && !cut && document.activeElement === document.body) {
      [...document.querySelectorAll<HTMLElement>(FALLBACK)]
        .find((element) => element.getClientRects().length > 0)
        ?.focus({ preventScroll: true });
    }

    hadCut.current = !!cut;
  }, [cut]);

  useEffect(() => {
    if (!isShown) {
      return;
    }

    const listeners = new AbortController();
    const { signal } = listeners;
    /** The name of what was cut. */
    const handleCut = () => handleStartMove(itemAt(document.activeElement ?? undefined));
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
          setCut(undefined);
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

  // useLayoutEffect
  useLayoutEffect(() => {
    if (drag) {
      ghost.current?.firstElementChild?.replaceChildren(drag.shape.copy);
    }
  });

  // handle
  const nameOf = (moving: Moving) => (moving.kind === 'host' ? moving.host.name : moving.folder.name);
  const find = (item?: Item): Moving | undefined => {
    const host = item?.kind === 'host' && hosts.find((h) => h.id === item.id);
    const folder = item?.kind === 'folder' && groups.find((g) => g.id === item.id);

    return host ? { kind: 'host', host } : folder ? { kind: 'folder', folder } : undefined;
  };
  /** Marks `item` as moving, for "Move here" to finish; the name of it, or nothing if it can't move now. */
  const handleStartMove = (item?: Item) => {
    const moving = find(item);

    if (!moving || isCovered()) {
      return undefined;
    }

    setMoved(undefined);
    setCut(item);

    return nameOf(moving);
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
  const handleMoved = (id: string, name: string, parentId?: string) => {
    setMoved({ name, target: groups.find((g) => g.id === parentId)?.name });

    if (id === cut?.id) {
      setCut(undefined);
    }
  };

  const handlePointerDown = (down: React.PointerEvent) => {
    const element = down.target as HTMLElement;
    const source = element.closest<HTMLElement>(SOURCE);
    const item = itemAt(element);

    if (down.button !== 0 || !source || !item || element.closest('[data-no-drag]')) {
      return;
    }

    const pointer = { x: down.clientX, y: down.clientY };
    const listeners = new AbortController();
    let shape: Shape | undefined;
    let over: Target | undefined;
    let place: HTMLElement | undefined;
    let hold: ReturnType<typeof setTimeout> | undefined;

    const update = (dragged: Shape) => {
      const previous = place;

      place = under(pointer.x, pointer.y)?.closest<HTMLElement>('[data-drop]') ?? undefined;

      const id = place?.dataset.drop || undefined;

      over = place && latest.current?.accepts(item, id) ? { id } : undefined;

      if (place !== previous) {
        clearTimeout(hold);

        if (id && id !== item.id && place?.getAttribute('aria-expanded') === 'false') {
          hold = setTimeout(() => latest.current?.hold(id), HOLD);
        }
      }

      // Not a render for every step of the pointer.
      const at = { x: pointer.x - dragged.grip.x, y: pointer.y - dragged.grip.y };

      if (ghost.current) {
        Object.assign(ghost.current.style, { left: `${at.x}px`, top: `${at.y}px` });
      }

      setDrag((prev) =>
        prev && !prev.over === !over && prev.over?.id === over?.id ? prev : { item, over, shape: dragged, at },
      );
    };

    startPointerDrag(down, {
      onMove: (e) => {
        if (!shape) {
          const { left, top, width } = source.getBoundingClientRect();
          const radius = getComputedStyle(source).borderRadius;
          const grip = { x: pointer.x - left, y: pointer.y - top };
          const started = { copy: source.cloneNode(true), width, radius, grip };

          shape = started;
          // The wheel moves the places under a pointer that rests.
          window.addEventListener('scroll', () => update(started), { capture: true, signal: listeners.signal });
        }

        Object.assign(pointer, { x: e.clientX, y: e.clientY });
        update(shape);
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

        if (shape) {
          swallowClick();
        }
      },
    });
  };

  const here = groups.some((g) => g.id === openFolder) ? openFolder : undefined;
  const cutItem = find(cut);

  // A later sync must not bring the mark back.
  if (cut && !cutItem) {
    setCut(undefined);
  }

  return {
    /** Starts a move without dragging or a shortcut; "Move here" in the bar finishes it. */
    startMove: (item: Item) => {
      handleStartMove(item);
    },
    /** For the elements around sources. */
    handlePointerDown,
    /** The id of what is dragged. */
    dragged: drag?.item.id,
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
          !accepts(drag.item, id) && ['pointer-events-none', id === drag.item.id && 'opacity-50'];
    },
    /** On `body`: a container query around it would shift a fixed element. */
    dragGhost:
      drag &&
      find(drag.item) &&
      createPortal(
        <>
          {/* WebKit leaves `:hover` on what a drag passed over, as it misses the button now and then. Under this nothing is hovered. */}
          <div
            data-drag-shield
            className="fixed inset-0 z-40"
            onWheel={(e) => {
              // The wheel still scrolls the list or tree below.
              for (let element = under(e.clientX, e.clientY); element; element = element.parentElement ?? undefined) {
                if (
                  element.scrollHeight > element.clientHeight &&
                  /auto|scroll/.test(getComputedStyle(element).overflowY)
                ) {
                  element.scrollBy(e.deltaX, e.deltaY);
                  break;
                }
              }
            }}
          />
          <div
            ref={ghost}
            inert
            className="pointer-events-none fixed z-50"
            style={{ left: drag.at.x, top: drag.at.y, width: drag.shape.width }}
          >
            {/* As in the list: a container for its queries, and no bullet for an `li`. The outline is for rows, which have no edge. */}
            <div
              className="bg-card outline-base-300 shadow-lift @container list-none opacity-70 outline"
              style={{ borderRadius: drag.shape.radius }}
            />
            {drag.over && (
              <span
                className="bg-primary text-primary-content absolute rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap"
                style={{ left: drag.shape.grip.x + 12, top: drag.shape.grip.y + 12 }}
              >
                {t.vault.moveHere}
              </span>
            )}
          </div>
        </>,
        document.body,
      ),
    status: (
      <div role="status" className="flex-none">
        {cut && cutItem && (
          <div className="bg-subtle mx-3 my-1 flex flex-wrap items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3">
            <span className="min-w-40 flex-1 break-words">{t.vault.moving(nameOf(cutItem))}</span>
            <Button disabled={!accepts(cut, here)} onClick={() => handleMove(cut, here)}>
              {t.vault.moveHere}
            </Button>
            <Button variant="ghost" onClick={() => setCut(undefined)}>
              {t.common.cancel}
            </Button>
          </div>
        )}
        {moved && <span className="sr-only">{t.vault.moved(moved.name, moved.target)}</span>}
      </div>
    ),
  };
}
