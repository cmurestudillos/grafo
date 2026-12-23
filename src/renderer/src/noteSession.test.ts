import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorCode } from '../../shared/errors';
import type { IpcReply } from '../../shared/ipc';
import type { SaveResult } from '../../shared/types';
import { AUTOSAVE_DELAY_MS, NoteSession, RETRY_DELAY_MS } from './noteSession';

/** Disco en memoria: la versión de un archivo es su propio texto. */
let files: Map<string, string>;
let failure: ErrorCode | null;
let saves: string[];
let beforeSaveReply: (() => void) | null;
let gone: boolean;
let session: NoteSession;

beforeEach(() => {
  vi.useFakeTimers();
  files = new Map([['a.md', 'uno']]);
  failure = null;
  saves = [];
  beforeSaveReply = null;
  gone = false;
  session = new NoteSession(
    'a.md',
    { text: 'uno', version: 'uno' },
    {
      read: (path) => {
        const text = files.get(path);
        return Promise.resolve(
          text === undefined
            ? { ok: false, code: 'entry-not-found' }
            : { ok: true, value: { text, version: text } },
        );
      },
      save: (path, text, expected): Promise<IpcReply<SaveResult>> => {
        if (failure) return Promise.resolve({ ok: false, code: failure });
        const current = files.get(path) ?? null;
        if (current !== expected && current !== text) {
          const disk = current === null ? null : { text: current, version: current };
          return Promise.resolve({ ok: true, value: { status: 'conflict', disk } });
        }
        files.set(path, text);
        saves.push(text);
        beforeSaveReply?.();
        return Promise.resolve({ ok: true, value: { status: 'saved', version: text } });
      },
      saveCopy: (path, text) => {
        files.set(`copia de ${path}`, text);
        return Promise.resolve({ ok: true, value: `copia de ${path}` });
      },
    },
    { onChange: vi.fn(), onError: vi.fn(), onCopySaved: vi.fn(), onGone: () => (gone = true) },
  );
});

afterEach(() => {
  vi.useRealTimers();
});

const type = (text: string): void => {
  session.edit(() => text);
};

describe('autoguardado', () => {
  it('espera a que se deje de escribir y guarda una vez', async () => {
    type('un');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    type('dos');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saves).toEqual(['dos']);
    expect(session.state.status).toBe('saved');
  });

  it('también guarda lo escrito mientras se guardaba', async () => {
    type('dos');
    beforeSaveReply = () => {
      beforeSaveReply = null;
      type('tres');
    };
    expect(await session.flush()).toBe(true);
    expect(files.get('a.md')).toBe('tres');
  });

  it('conserva los cambios si falla y lo vuelve a intentar', async () => {
    failure = 'disk-full';
    type('dos');
    expect(await session.flush()).toBe(false);
    expect(session.state.status).toBe('failed');
    failure = null;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    expect(files.get('a.md')).toBe('dos');
    expect(session.state.status).toBe('saved');
  });
});

describe('cambios externos', () => {
  it('recarga si no hay nada sin guardar', async () => {
    files.set('a.md', 'externo');
    await session.checkDisk();
    expect(session.state).toMatchObject({ text: 'externo', revision: 1, conflict: null });
  });

  it('ignora el aviso de su propio guardado', async () => {
    type('dos');
    await session.flush();
    await session.checkDisk();
    expect(session.state.revision).toBe(0);
  });

  it('cierra la nota borrada solo si no hay nada sin guardar', async () => {
    files.delete('a.md');
    type('dos');
    await session.checkDisk();
    expect(gone).toBe(false);
    expect(session.state.conflict).toEqual({ disk: null });
    await session.resolve('disk');
    expect(gone).toBe(true);
  });
});

describe('conflictos', () => {
  beforeEach(async () => {
    type('mío');
    files.set('a.md', 'externo');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
  });

  it('pausa el autoguardado hasta que se elige', async () => {
    type('mío 2');
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 2);
    expect(await session.flush()).toBe(false);
    expect(files.get('a.md')).toBe('externo');
    expect(session.hasUnsavedChanges).toBe(true);
  });

  it('conserva la mía', async () => {
    await session.resolve('mine');
    expect(files.get('a.md')).toBe('mío');
    expect(session.state).toMatchObject({ status: 'saved', conflict: null });
  });

  it('vuelve a avisar si el disco cambia otra vez antes de elegir', async () => {
    files.set('a.md', 'externo 2');
    await session.resolve('mine');
    expect(files.get('a.md')).toBe('externo 2');
    expect(session.state.conflict?.disk?.text).toBe('externo 2');
  });

  it('carga la del disco', async () => {
    await session.resolve('disk');
    expect(session.state).toMatchObject({ text: 'externo', status: 'saved', conflict: null });
    expect(files.get('a.md')).toBe('externo');
  });

  it('guarda la mía como copia y carga la del disco', async () => {
    await session.resolve('copy');
    expect(files.get('copia de a.md')).toBe('mío');
    expect(session.state).toMatchObject({ text: 'externo', conflict: null });
  });
});

describe('cambio de ruta', () => {
  it('guarda antes, y lo escrito durante el cambio va a la ruta nueva', async () => {
    type('dos');
    await session.relocate(() => {
      expect(files.get('a.md')).toBe('dos');
      files.delete('a.md');
      files.set('b.md', 'dos');
      type('tres');
      return Promise.resolve('b.md');
    });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect([...files]).toEqual([['b.md', 'tres']]);
  });
});
