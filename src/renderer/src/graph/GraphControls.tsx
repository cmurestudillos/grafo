import { useId, useMemo, useState } from 'react';
import {
  DEFAULT_GRAPH_SETTINGS,
  FORCE_NAMES,
  FORCE_RANGES,
  MAX_DEPTH,
  type GraphData,
  type GraphGroup,
} from '../../../shared/graph';
import type { Messages } from '../../../shared/i18n';
import type { GraphKind } from '../../../shared/layout';
import { CloseIcon } from '../icons';
import { useAppStore } from '../store';

/** Se distinguen entre sí en los dos temas. */
const GROUP_COLORS = ['#c2553d', '#2f7fb5', '#6a9a3a', '#b8860b', '#8a5bb0', '#2a9d8f'];

interface Props {
  kind: GraphKind;
  data: GraphData | null;
  messages: Messages;
}

export function GraphControls({ kind, data, messages }: Props) {
  const settings = useAppStore((state) => state.graphSettings);
  const folders = useAppStore((state) => state.vault?.folders);
  const { changeGraph } = useAppStore.getState();
  const id = useId();
  const tags = useMemo(
    () => [...new Set(data?.nodes.flatMap((node) => node.tags))].sort((a, b) => a.localeCompare(b)),
    [data],
  );
  const lists = { tag: `${id}-tags`, folder: `${id}-folders` };
  const options = { tag: tags, folder: folders ?? [] };
  const { groups, forces } = settings;

  const setGroup = (index: number, change: Partial<GraphGroup>): void => {
    changeGraph({
      groups: groups.map((group, at) => (at === index ? { ...group, ...change } : group)),
    });
  };

  return (
    <div className="graph-controls" role="group" aria-label={messages.graphControls}>
      <datalist id={lists.tag}>
        {tags.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
      <datalist id={lists.folder}>
        {folders?.map((folder) => (
          <option key={folder} value={folder} />
        ))}
      </datalist>

      {kind === 'local' && (
        <Slider
          label={messages.graphDepth}
          range={{ min: 1, max: MAX_DEPTH, step: 1 }}
          value={settings.depth}
          onChange={(depth) => {
            changeGraph({ depth });
          }}
        />
      )}

      <h3>{messages.graphFilters}</h3>
      {(['tag', 'folder'] as const).map((name) => (
        <label key={name}>
          {messages.graphMatch[name]}
          <DraftInput
            value={settings[name]}
            list={lists[name]}
            options={options[name]}
            onChange={(value) => {
              changeGraph({ [name]: value });
            }}
          />
        </label>
      ))}
      {(['orphans', 'attachments'] as const).map((name) => (
        <label key={name} className="check">
          <input
            type="checkbox"
            checked={settings[name]}
            onChange={(event) => {
              changeGraph({ [name]: event.target.checked });
            }}
          />
          {messages.graphShow[name]}
        </label>
      ))}

      <h3>{messages.graphGroups}</h3>
      {groups.map((group, index) => (
        <div
          key={index}
          className="graph-group"
          role="group"
          aria-label={messages.graphGroup(index + 1)}
        >
          <input
            type="color"
            aria-label={messages.groupColor}
            value={group.color}
            onChange={(event) => {
              setGroup(index, { color: event.target.value });
            }}
          />
          <select
            aria-label={messages.groupKind}
            value={group.kind}
            onChange={(event) => {
              setGroup(index, { kind: event.target.value === 'tag' ? 'tag' : 'folder', value: '' });
            }}
          >
            <option value="tag">{messages.graphMatch.tag}</option>
            <option value="folder">{messages.graphMatch.folder}</option>
          </select>
          <DraftInput
            label={messages.groupValue}
            value={group.value}
            list={lists[group.kind]}
            options={options[group.kind]}
            onChange={(value) => {
              setGroup(index, { value });
            }}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={messages.removeGroup}
            title={messages.removeGroup}
            onClick={() => {
              changeGraph({ groups: groups.filter((_group, at) => at !== index) });
            }}
          >
            <CloseIcon />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          const color = GROUP_COLORS[groups.length % GROUP_COLORS.length] ?? '#2f7fb5';
          changeGraph({ groups: [...groups, { kind: 'tag', value: '', color }] });
        }}
      >
        {messages.addGroup}
      </button>

      <h3>{messages.graphForces}</h3>
      {FORCE_NAMES.map((name) => (
        <Slider
          key={name}
          label={messages.forceNames[name]}
          range={FORCE_RANGES[name]}
          value={forces[name]}
          onChange={(value) => {
            changeGraph({ forces: { ...forces, [name]: value } });
          }}
        />
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          changeGraph({ forces: DEFAULT_GRAPH_SETTINGS.forces });
        }}
      >
        {messages.resetForces}
      </button>
    </div>
  );
}

interface SliderProps {
  label: string;
  range: { min: number; max: number; step: number };
  value: number;
  onChange: (value: number) => void;
}

function Slider({ label, range, value, onChange }: SliderProps) {
  return (
    <label className="slider">
      <span>{label}</span>
      <span aria-hidden="true">{value}</span>
      <input
        type="range"
        {...range}
        value={value}
        onChange={(event) => {
          onChange(event.target.valueAsNumber);
        }}
      />
    </label>
  );
}

interface DraftInputProps {
  label?: string;
  value: string;
  list: string;
  options: readonly string[];
  onChange: (value: string) => void;
}

/** Se aplica al terminar o al llegar a una opción: a medio escribir, el grafo quedaría vacío. */
function DraftInput({ label, value, list, options, onChange }: DraftInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const accept = (): void => {
    if (draft !== null && draft.trim() !== value) onChange(draft.trim());
    setDraft(null);
  };
  return (
    <input
      type="text"
      aria-label={label}
      list={list}
      spellCheck={false}
      value={draft ?? value}
      onChange={(event) => {
        const text = event.target.value;
        if (text !== '' && !options.includes(text)) {
          setDraft(text);
          return;
        }
        setDraft(null);
        onChange(text);
      }}
      onBlur={accept}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) accept();
      }}
    />
  );
}
