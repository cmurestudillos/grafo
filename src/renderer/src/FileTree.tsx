import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent } from 'react';
import type { Messages } from '../../shared/i18n';
import { isInside, parentOf } from '../../shared/paths';
import { indexTree, visibleRows, type TreeRow } from '../../shared/tree';
import type { NoteListing } from '../../shared/types';
import { labelOf, runCommand, wantsNewTab, type CommandId } from './commands';
import { DRAGGED_FILE } from './canvas/dragged';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { CanvasIcon, ChevronIcon } from './icons';
import { useAppStore } from './store';

/** Igual que `.tree-row` en styles.css. Con filas de alto fijo, virtualizar es una división. */
const ROW_HEIGHT = 28;
const OVERSCAN = 8;

interface Props {
  listing: NoteListing;
  messages: Messages;
}

interface OpenMenu {
  x: number;
  y: number;
  /** `null` sobre el espacio vacío: actúa en la raíz. */
  row: TreeRow | null;
}

const rowId = (index: number): string => `tree-row-${index}`;

/** Carpeta en la que cae algo soltado o creado sobre una fila. */
const folderOf = (row: TreeRow | null): string => {
  if (row === null) return '';
  return row.kind === 'folder' ? row.path : parentOf(row.path);
};

export function FileTree({ listing, messages }: Props) {
  const expanded = useAppStore((state) => state.expanded);
  const renaming = useAppStore((state) => state.renaming);
  const openPath = useAppStore((state) => state.file?.path);
  const actions = useAppStore.getState();

  const { folders, notes, canvases } = listing;
  const index = useMemo(() => indexTree({ folders, notes, canvases }), [folders, notes, canvases]);
  const rows = useMemo(() => visibleRows(index, expanded), [index, expanded]);

  const container = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 0 });
  const [activePath, setActivePath] = useState<string | null>(openPath ?? null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const dragged = useRef<string | null>(null);
  const [dropFolder, setDropFolder] = useState<string | null>(null);

  useLayoutEffect(() => {
    const element = container.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      setViewport({ top: element.scrollTop, height: element.clientHeight });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  const reveal = (position: number): void => {
    const element = container.current;
    if (element === null || position < 0) return;
    const top = position * ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight) {
      element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
    }
  };

  // Al volver de la búsqueda, el árbol empieza de nuevo: se va a la nota abierta.
  useEffect(() => {
    const { revealed } = useAppStore.getState();
    if (revealed !== null) setActivePath(revealed);
    reveal(rows.findIndex((row) => row.path === (revealed ?? openPath)));
    // Solo al montarlo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al crear algo fuera de la vista, su fila no existe en el DOM hasta desplazarse a ella.
  const renamingPath = renaming?.path;
  useEffect(() => {
    if (renamingPath === undefined) return;
    setActivePath(renamingPath);
    reveal(rows.findIndex((row) => row.path === renamingPath));
    // Solo al empezar: los cambios posteriores del árbol no deben mover la vista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renamingPath]);

  const activeIndex = rows.findIndex((row) => row.path === activePath);
  const activeRow = rows[activeIndex];

  const activate = (row: TreeRow, inNewTab = false): void => {
    setActivePath(row.path);
    if (row.kind === 'folder') actions.toggleFolder(row.path);
    else void actions.openNote(row.path, inNewTab);
  };

  const goTo = (position: number): void => {
    const target = Math.max(0, Math.min(rows.length - 1, position));
    const row = rows[target];
    if (!row) return;
    setActivePath(row.path);
    reveal(target);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    // El campo del nombre vive dentro del árbol, pero usa sus propias teclas.
    if (event.target !== event.currentTarget) return;
    const page = Math.max(1, Math.floor(viewport.height / ROW_HEIGHT) - 1);
    switch (event.key) {
      case 'ArrowDown':
        goTo(activeIndex + 1);
        break;
      case 'ArrowUp':
        goTo(activeIndex - 1);
        break;
      case 'PageDown':
        goTo(activeIndex + page);
        break;
      case 'PageUp':
        goTo(activeIndex - page);
        break;
      case 'Home':
        goTo(0);
        break;
      case 'End':
        goTo(rows.length - 1);
        break;
      case 'ArrowRight':
        if (activeRow?.kind !== 'folder') return;
        if (expanded.has(activeRow.path)) goTo(activeIndex + 1);
        else actions.toggleFolder(activeRow.path);
        break;
      case 'ArrowLeft':
        if (!activeRow) return;
        if (activeRow.kind === 'folder' && expanded.has(activeRow.path)) {
          actions.toggleFolder(activeRow.path);
        } else if (activeRow.depth > 0) {
          goTo(rows.findIndex((row) => row.path === parentOf(activeRow.path)));
        }
        break;
      case 'Enter':
        if (activeRow) activate(activeRow);
        break;
      case 'F2':
        if (activeRow) runCommand('rename-entry', activeRow);
        break;
      case 'Backspace':
        // Los teclados de Mac no tienen Supr: allí se borra con ⌘⌫, como en el Finder.
        if (!event.metaKey) return;
        if (activeRow) runCommand('trash-entry', activeRow);
        break;
      case 'Delete':
        if (activeRow) runCommand('trash-entry', activeRow);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const onContextMenu = (event: MouseEvent, row: TreeRow | null): void => {
    event.preventDefault();
    event.stopPropagation();
    if (row) setActivePath(row.path);
    setMenu({ x: event.clientX, y: event.clientY, row });
  };

  const closeMenu = (): void => {
    setMenu(null);
    container.current?.focus();
  };

  const menuItems = ({ row }: OpenMenu): MenuItem[] => {
    const ids: CommandId[] = ['new-note', 'new-canvas', 'new-folder'];
    if (row === null || row.kind === 'folder') ids.push('set-attachments');
    if (row) ids.push('toggle-bookmark', 'rename-entry', 'move-entry', 'trash-entry');
    const target = row ?? { kind: 'folder', path: '' };
    return ids.map((id) => ({
      label: labelOf(id, messages),
      run: () => {
        runCommand(id, target);
      },
    }));
  };

  const onDragOver = (event: DragEvent, row: TreeRow | null): void => {
    const source = dragged.current;
    if (source === null) return;
    event.stopPropagation();
    const folder = folderOf(row);
    const isValid = parentOf(source) !== folder && !isInside(folder, source);
    setDropFolder(isValid ? folder : null);
    if (isValid) event.preventDefault();
  };

  const onDrop = (event: DragEvent, row: TreeRow | null): void => {
    const source = dragged.current;
    if (source === null) return;
    event.preventDefault();
    event.stopPropagation();
    dragged.current = null;
    setDropFolder(null);
    void actions.moveEntry(source, folderOf(row));
  };

  const first = Math.max(0, Math.floor(viewport.top / ROW_HEIGHT) - OVERSCAN);
  const last = Math.ceil((viewport.top + viewport.height) / ROW_HEIGHT) + OVERSCAN;

  return (
    <>
      <div
        ref={container}
        className={dropFolder === '' ? 'tree drop-target' : 'tree'}
        role="tree"
        aria-label={messages.noteTree}
        aria-activedescendant={activeRow ? rowId(activeIndex) : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(event) => {
          const { scrollTop, clientHeight } = event.currentTarget;
          setViewport({ top: scrollTop, height: clientHeight });
        }}
        onContextMenu={(event) => {
          onContextMenu(event, null);
        }}
        onDragOver={(event) => {
          onDragOver(event, null);
        }}
        onDragLeave={(event) => {
          if (event.target === event.currentTarget) setDropFolder(null);
        }}
        onDrop={(event) => {
          onDrop(event, null);
        }}
      >
        <div role="presentation" style={{ height: rows.length * ROW_HEIGHT }}>
          {rows.slice(first, last).map((row, offset) => {
            const position = first + offset;
            const isFolder = row.kind === 'folder';
            const classes = ['tree-row'];
            if (row.path === activePath) classes.push('active');
            if (isFolder && row.path === dropFolder) classes.push('drop-target');
            return (
              <div
                key={row.path}
                id={rowId(position)}
                className={classes.join(' ')}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-selected={row.path === openPath}
                aria-expanded={isFolder ? expanded.has(row.path) : undefined}
                title={row.name}
                draggable={row.path !== renamingPath}
                style={{
                  top: position * ROW_HEIGHT,
                  paddingLeft: 10 + row.depth * 16 + (isFolder ? 0 : 20),
                }}
                onClick={(event) => {
                  if (row.path !== renamingPath) activate(row, wantsNewTab(event));
                }}
                onMouseDown={(event) => {
                  // El botón central activaría el desplazamiento automático.
                  if (event.button === 1) event.preventDefault();
                }}
                onAuxClick={(event) => {
                  if (event.button === 1 && !isFolder) activate(row, true);
                }}
                onContextMenu={(event) => {
                  onContextMenu(event, row);
                }}
                onDragStart={(event) => {
                  dragged.current = row.path;
                  event.dataTransfer.effectAllowed = 'copyMove';
                  event.dataTransfer.setData('text/plain', row.name);
                  // Para soltarla en un canvas.
                  if (!isFolder) event.dataTransfer.setData(DRAGGED_FILE, row.path);
                }}
                onDragEnd={() => {
                  dragged.current = null;
                  setDropFolder(null);
                }}
                onDragOver={(event) => {
                  onDragOver(event, row);
                }}
                onDrop={(event) => {
                  onDrop(event, row);
                }}
              >
                {isFolder && <ChevronIcon />}
                {row.path === renamingPath ? (
                  <NameInput
                    name={row.name}
                    label={messages.newName}
                    onAccept={(name) => {
                      container.current?.focus();
                      void actions.renameEntry(row.path, name);
                    }}
                    onCancel={() => {
                      container.current?.focus();
                      actions.cancelRenaming();
                    }}
                  />
                ) : (
                  <>
                    {row.kind === 'canvas' && <CanvasIcon />}
                    <span>{row.name}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={messages.entryActions(menu.row?.name ?? messages.noteTree)}
          items={menuItems(menu)}
          onClose={closeMenu}
        />
      )}
    </>
  );
}

interface NameInputProps {
  name: string;
  label: string;
  onAccept: (name: string) => void;
  onCancel: () => void;
}

function NameInput({ name, label, onAccept, onCancel }: NameInputProps) {
  const input = useRef<HTMLInputElement>(null);
  // Aceptar o cancelar quita el foco, y eso no debe contar como una segunda respuesta.
  const done = useRef(false);

  useEffect(() => {
    done.current = false;
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (accept: boolean): void => {
    if (done.current) return;
    done.current = true;
    const value = input.current?.value.trim() ?? '';
    if (accept && value !== '' && value !== name) onAccept(value);
    else onCancel();
  };

  return (
    <input
      ref={input}
      defaultValue={name}
      aria-label={label}
      spellCheck={false}
      onBlur={() => {
        finish(true);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') finish(true);
        else if (event.key === 'Escape') finish(false);
      }}
    />
  );
}
