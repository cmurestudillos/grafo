import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { foldForFuzzy, fuzzyMatch } from '../../shared/fuzzy';
import type { Messages } from '../../shared/i18n';
import type { IpcResult } from '../../shared/ipc';
import { documentsOf } from '../../shared/tree';
import {
  baseNameOf,
  DOCUMENT_EXTENSION,
  isInside,
  noteNameOf,
  NOTE_EXTENSION,
  parentOf,
} from '../../shared/paths';
import {
  availableCommands,
  labelOf,
  runCommand,
  shortcutOf,
  wantsNewTab,
  type CommandId,
} from './commands';
import { pluginCommands } from './plugins/runtime';
import { useAppStore, type PaletteMode } from './store';

const MAX_SHOWN = 50;
/** Encontrar la nota por su carpeta vale menos que por su nombre. */
const PATH_PENALTY = 60;

interface Option {
  id: string;
  title: string;
  detail: string;
  shortcut?: string | null;
  /** Con ⌘/Ctrl, las notas se abren en una pestaña nueva. */
  run: (inNewTab: boolean) => void;
}

interface Candidate extends Option {
  foldedTitle: string;
  /** También se busca aquí, con menos peso. */
  foldedPath: string | null;
}

interface Shown {
  option: Option;
  positions: readonly number[];
}

interface Props {
  mode: PaletteMode;
  target: string | null;
  messages: Messages;
}

const candidate = (option: Option, path: string | null = null): Candidate => ({
  ...option,
  title: option.title.normalize('NFC'),
  foldedTitle: foldForFuzzy(option.title),
  foldedPath: path === null ? null : foldForFuzzy(path),
});

/** Quick switcher, paleta de comandos y elección de carpeta. */
export function Palette({ mode, target, messages }: Props) {
  const { closePalette, createNote, focusNote } = useAppStore.getState();
  const candidates = useCandidates(mode, target, messages);
  const [text, setText] = useState('');
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // Al cerrar, el foco vuelve a donde estaba.
  useLayoutEffect(() => {
    const previous = document.activeElement;
    input.current?.focus();
    return () => {
      if (!(previous instanceof HTMLElement)) return;
      // Salvo que la acción haya pasado a otro panel: el foco lo traería de vuelta.
      const pane = previous.closest<HTMLElement>('.pane')?.dataset['group'];
      const { focused } = useAppStore.getState().layout;
      if (pane === undefined || pane === focused) previous.focus();
    };
  }, []);

  const shown = useMemo(() => filter(candidates, text), [candidates, text]);
  const options = useMemo(() => {
    const name = text.trim().replace(NOTE_EXTENSION, '');
    const isNew =
      mode === 'notes' &&
      name !== '' &&
      !candidates.some(({ foldedTitle }) => foldedTitle === foldForFuzzy(name));
    if (!isNew) return shown;
    const create: Option = {
      id: 'create',
      title: messages.createNamed(name),
      detail: '',
      run: () => void createNote(name).then(focusNote),
    };
    return [...shown, { option: create, positions: [] }];
  }, [candidates, createNote, focusNote, messages, mode, shown, text]);
  const active = Math.min(selected, options.length - 1);

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, options]);

  const choose = (shownOption: Shown | undefined, inNewTab: boolean): void => {
    if (!shownOption) return;
    closePalette();
    shownOption.option.run(inNewTab);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    const last = options.length - 1;
    if (event.key === 'ArrowDown') setSelected(active >= last ? 0 : active + 1);
    else if (event.key === 'ArrowUp') setSelected(active <= 0 ? Math.max(0, last) : active - 1);
    else if (event.key === 'Enter')
      choose(
        options[active],
        wantsNewTab({ metaKey: event.metaKey, ctrlKey: event.ctrlKey, button: 0 }),
      );
    else if (event.key === 'Escape') closePalette();
    // El foco no sale del campo: lo de detrás no se puede usar.
    else if (event.key !== 'Tab') return;
    event.preventDefault();
  };

  const label = {
    notes: messages.switcherPlaceholder,
    commands: messages.commandsPlaceholder,
    move: messages.moveToPlaceholder,
    attachments: messages.attachmentsPlaceholder,
    templates: messages.templatesPlaceholder,
    card: messages.cardPlaceholder,
  }[mode];

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closePalette();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label={label}>
        <input
          ref={input}
          role="combobox"
          aria-label={label}
          aria-expanded="true"
          aria-controls="palette-options"
          aria-activedescendant={options.length > 0 ? `palette-option-${active}` : undefined}
          placeholder={label}
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
        />
        {options.length === 0 && <p className="muted">{messages.nothingFound}</p>}
        <ul ref={list} id="palette-options" role="listbox" aria-label={label}>
          {options.map((item, index) => (
            <li
              key={item.option.id}
              id={`palette-option-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => {
                // El clic no debe quitar el foco al campo antes de elegir.
                event.preventDefault();
              }}
              onClick={(event) => {
                choose(item, wantsNewTab(event));
              }}
            >
              <span>{highlighted(item.option.title, item.positions)}</span>
              <small>{item.option.detail}</small>
              {item.option.shortcut && <kbd>{item.option.shortcut}</kbd>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function useCandidates(mode: PaletteMode, target: string | null, messages: Messages): Candidate[] {
  const vault = useAppStore((state) => state.vault);
  const aliases = useIndexed('index:aliases', mode === 'notes');
  const attachments = useIndexed('index:attachments', mode === 'card');
  // Cambian con la lista a la vista: por ejemplo, si una nota termina de abrirse.
  const available = useAppStore((state) =>
    mode === 'commands' ? availableCommands(state).join(' ') : '',
  );

  return useMemo(() => {
    const state = useAppStore.getState();
    switch (mode) {
      case 'commands':
        return [
          ...(available.split(' ') as CommandId[]).map((id) =>
            candidate({
              id,
              title: labelOf(id, messages),
              detail: '',
              shortcut: shortcutOf(id, messages),
              run: () => {
                runCommand(id);
              },
            }),
          ),
          ...pluginCommands().map(({ run, ...command }) =>
            candidate({
              ...command,
              run: () => {
                run();
              },
            }),
          ),
        ];
      case 'move':
      case 'attachments':
        return ['', ...(vault?.folders ?? [])]
          .filter(
            (folder) =>
              mode === 'attachments' ||
              (target !== null && parentOf(target) !== folder && !isInside(folder, target)),
          )
          .map((folder) =>
            candidate({
              id: folder,
              title: folder === '' ? messages.vaultRoot : folder,
              detail: '',
              run: () => {
                if (mode === 'attachments') void state.setAttachmentFolder(folder);
                else if (target !== null) void state.moveEntry(target, folder);
              },
            }),
          );
      case 'card': {
        // Un canvas ya cuenta como adjunto en el índice.
        const notes = vault?.notes.map(({ path }) => path) ?? [];
        return [...notes, ...attachments].map((path) =>
          candidate(
            {
              id: path,
              title: NOTE_EXTENSION.test(path) ? noteNameOf(path) : baseNameOf(path),
              detail: parentOf(path),
              run: () => {
                state.requestCard(path);
              },
            },
            path,
          ),
        );
      }
      case 'templates': {
        const { templateFolder } = state.organization;
        return (vault?.notes ?? [])
          .filter(({ path }) => isInside(path, templateFolder))
          .map(({ path }) =>
            candidate({
              id: path,
              title: noteNameOf(path),
              detail: parentOf(path),
              run: () => void state.insertTemplate(path),
            }),
          );
      }
      case 'notes': {
        const open = (path: string) => (inNewTab: boolean) =>
          void state.openNote(path, inNewTab).then(state.focusNote);
        const notes = vault ? documentsOf(vault) : [];
        const existing = new Set(notes.map(({ path }) => path));
        // La abierta va al final de las recientes: lo normal es querer ir a otra.
        const current = state.file?.path;
        const recent = state.recentNotes.filter((path) => existing.has(path) && path !== current);
        const isRecent = new Set(recent);
        const others = notes.map(({ path }) => path).filter((path) => !isRecent.has(path));
        return [
          ...[...recent, ...others].map((path) =>
            candidate(
              { id: path, title: noteNameOf(path), detail: parentOf(path), run: open(path) },
              path.replace(DOCUMENT_EXTENSION, ''),
            ),
          ),
          ...aliases
            .filter(({ path }) => existing.has(path))
            .map(({ alias, path }) =>
              candidate({
                id: `${path}\n${alias}`,
                title: alias,
                detail: noteNameOf(path),
                run: open(path),
              }),
            ),
        ];
      }
    }
  }, [aliases, attachments, available, messages, mode, target, vault]);
}

/** Lo que solo sabe el índice. Vacío hasta que responde. */
function useIndexed<C extends 'index:aliases' | 'index:attachments'>(
  channel: C,
  isNeeded: boolean,
): IpcResult<C> {
  const [items, setItems] = useState<IpcResult<C>>([]);
  useEffect(() => {
    if (!isNeeded) return;
    let isCurrent = true;
    void window.grafo.invoke(channel).then((reply) => {
      if (isCurrent && reply.ok) setItems(reply.value);
    });
    return () => {
      isCurrent = false;
    };
  }, [channel, isNeeded]);
  return items;
}

function filter(candidates: readonly Candidate[], text: string): Shown[] {
  const query = foldForFuzzy(text.trim());
  if (query === '') {
    return candidates.slice(0, MAX_SHOWN).map((option) => ({ option, positions: [] }));
  }
  const found: (Shown & { score: number })[] = [];
  for (const option of candidates) {
    const byTitle = fuzzyMatch(query, option.foldedTitle);
    const byPath = option.foldedPath === null ? null : fuzzyMatch(query, option.foldedPath);
    const pathScore = byPath ? byPath.score - PATH_PENALTY : -Infinity;
    if (byTitle && byTitle.score >= pathScore) found.push({ option, ...byTitle });
    else if (byPath) found.push({ option, positions: [], score: pathScore });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, MAX_SHOWN);
}

function highlighted(title: string, positions: readonly number[]): ReactNode {
  if (positions.length === 0) return title;
  const marked = new Set(positions);
  const parts: { text: string; isMarked: boolean }[] = [];
  for (let index = 0; index < title.length; index++) {
    const isMarked = marked.has(index);
    const last = parts.at(-1);
    if (last?.isMarked === isMarked) last.text += title.charAt(index);
    else parts.push({ text: title.charAt(index), isMarked });
  }
  return parts.map(({ text, isMarked }, index) =>
    isMarked ? <mark key={index}>{text}</mark> : text,
  );
}
