import type { EditorView } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import {
  addListItem,
  convertProperty,
  PROPERTY_TYPES,
  readProperties,
  removeListItem,
  removeProperty,
  renameProperty,
  setProperty,
  type Property,
  type PropertyType,
  type TextChange,
} from '../../shared/editProperties';
import { messagesFor, type Messages } from '../../shared/i18n';
import { parseLinkText } from '../../shared/parser/linkText';
import { CloseIcon, OpenIcon } from './icons';
import { onOpen } from './openClicks';
import { applyChange, createProperty, headOf, takeCreated } from './propertyEdits';
import { useAppStore } from './store';

interface Props {
  /** Principio de la nota, con el frontmatter. */
  head: string;
  path: string;
  /** Editor de la nota: los cambios se hacen en él, también en modo lectura. */
  view: EditorView;
}

/** Tabla de propiedades. No se muestra si la nota no tiene frontmatter o no se puede leer. */
export function Properties({ head, path, view }: Props) {
  const language = useAppStore((state) => state.settings?.language ?? 'es');
  const messages = messagesFor(language);
  const properties = useMemo(() => readProperties(head), [head]);

  if (properties === null) return null;
  return (
    <section className="properties" aria-label={messages.properties}>
      {properties.map((property, index) => (
        // Por posición: al cambiar el nombre, la fila sigue siendo la misma.
        <Row key={index} property={property} path={path} view={view} messages={messages} />
      ))}
      <button
        type="button"
        className="add"
        onClick={() => {
          createProperty(view, messages.newProperty, true);
        }}
      >
        {messages.addProperty}
      </button>
    </section>
  );
}

interface RowProps {
  property: Property;
  path: string;
  view: EditorView;
  messages: Messages;
}

function Row({ property, path, view, messages }: RowProps) {
  const { key, type, value } = property;
  const name = useRef<HTMLInputElement>(null);
  /** Sobre el texto de ahora mismo, no sobre el que se pintó. */
  const edit = (change: (text: string) => TextChange | null): boolean =>
    applyChange(view, change(headOf(view)));

  useEffect(() => {
    if (!takeCreated(view, key)) return;
    name.current?.focus();
    name.current?.select();
  }, [view, key]);

  return (
    <div className="property" role="group" aria-label={key}>
      <Field
        inputRef={name}
        className="name"
        label={messages.propertyName}
        value={key}
        onAccept={(text) => edit((head) => renameProperty(head, key, text))}
      />
      <select
        aria-label={messages.propertyType}
        title={messages.propertyTypes[type]}
        value={type}
        disabled={type === 'complex'}
        onChange={(event) => {
          const wanted = event.target.value as PropertyType;
          const converted =
            convertProperty(property, wanted) ?? (wanted === 'date' ? today() : null);
          edit((head) => setProperty(head, key, converted, wanted === 'date'));
        }}
      >
        {PROPERTY_TYPES.map((option) => (
          <option
            key={option}
            value={option}
            disabled={
              convertProperty(property, option) === undefined &&
              !(option === 'date' && type === 'text' && value === '')
            }
          >
            {messages.propertyTypes[option]}
          </option>
        ))}
        {type === 'complex' && <option value="complex">{messages.propertyTypes.complex}</option>}
      </select>
      <div className="value">
        <Value property={property} path={path} edit={edit} messages={messages} />
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label={messages.removeProperty(key)}
        title={messages.removeProperty(key)}
        disabled={type === 'complex' && key === ''}
        onClick={() => {
          edit((head) => removeProperty(head, key));
        }}
      >
        <CloseIcon />
      </button>
    </div>
  );
}

interface ValueProps {
  property: Property;
  path: string;
  edit: (change: (text: string) => TextChange | null) => boolean;
  messages: Messages;
}

function Value({ property: { key, type, value, items }, path, edit, messages }: ValueProps) {
  const label = messages.propertyValue(key);
  switch (type) {
    case 'complex':
      return (
        <code title={messages.complexProperty} aria-label={label}>
          {value}
        </code>
      );
    case 'checkbox':
      return (
        <input
          type="checkbox"
          aria-label={label}
          checked={value.toLowerCase() === 'true'}
          onChange={(event) => {
            const { checked } = event.target;
            edit((head) => setProperty(head, key, checked));
          }}
        />
      );
    case 'date':
      return (
        <Field
          type="date"
          label={label}
          value={value}
          onAccept={(text) => edit((head) => setProperty(head, key, text || null, text !== ''))}
        />
      );
    case 'number':
      return (
        <Field
          type="number"
          label={label}
          value={value}
          onAccept={(text) => {
            const number = Number(text);
            if (!Number.isFinite(number)) return false;
            return edit((head) => setProperty(head, key, text === '' ? null : number));
          }}
        />
      );
    case 'text':
      return (
        <>
          <Field
            label={label}
            value={value}
            onAccept={(text) => edit((head) => setProperty(head, key, text === '' ? null : text))}
          />
          <LinkButton text={value} path={path} messages={messages} />
        </>
      );
    case 'list':
      return (
        <ul>
          {items.map((item, index) => (
            <li key={`${index} ${item}`}>
              <span>{item}</span>
              <LinkButton text={item} path={path} messages={messages} />
              <button
                type="button"
                aria-label={messages.removeItem(item)}
                title={messages.removeItem(item)}
                onClick={() => {
                  edit((head) => removeListItem(head, key, index));
                }}
              >
                <CloseIcon />
              </button>
            </li>
          ))}
          <li className="new">
            <Field
              label={messages.addItem(key)}
              value=""
              placeholder={messages.addItemHint}
              onAccept={(text) => text !== '' && edit((head) => addListItem(head, key, text))}
              isCleared
            />
          </li>
        </ul>
      );
  }
}

/** Abre la nota si el valor es un wikilink. */
function LinkButton({ text, path, messages }: { text: string; path: string; messages: Messages }) {
  const { followLink } = useAppStore.getState();
  const content = /^\s*\[\[([^[\]\n]+)\]\]\s*$/.exec(text)?.[1];
  if (content === undefined) return null;
  const link = { kind: 'wikilink', ...parseLinkText(content) } as const;
  return (
    <button
      type="button"
      aria-label={messages.openLink(link.target)}
      title={messages.openLink(link.target)}
      {...onOpen((inNewTab) => followLink(path, link, inNewTab))}
    >
      <OpenIcon />
    </button>
  );
}

const today = (): string => {
  const now = new Date();
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

interface FieldProps {
  inputRef?: RefObject<HTMLInputElement>;
  type?: 'text' | 'date' | 'number';
  className?: string;
  label: string;
  value: string;
  placeholder?: string;
  /** Devuelve si se ha podido cambiar. Si no, vuelve el valor anterior. */
  onAccept: (text: string) => boolean;
  /** Se vacía al aceptar, para escribir otro. */
  isCleared?: boolean;
}

/** Se aplica al terminar: cada tecla cambiaría el archivo y el tipo del valor. */
function Field({
  inputRef,
  type = 'text',
  className,
  label,
  value,
  placeholder,
  onAccept,
  isCleared,
}: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const accept = (input: HTMLInputElement): void => {
    // Un número o una fecha a medias llegan vacíos: no deben borrar el valor.
    if (draft !== null && draft !== value && !input.validity.badInput) onAccept(draft);
    setDraft(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      accept(event.currentTarget);
      if (!isCleared) event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      setDraft(null);
    } else return;
    event.preventDefault();
  };
  return (
    <input
      ref={inputRef}
      type={type}
      step={type === 'number' ? 'any' : undefined}
      className={className}
      aria-label={label}
      title={type === 'text' ? value : undefined}
      placeholder={placeholder}
      spellCheck={false}
      value={draft ?? value}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={(event) => {
        accept(event.currentTarget);
      }}
      onKeyDown={onKeyDown}
    />
  );
}
