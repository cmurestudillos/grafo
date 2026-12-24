import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Permission } from '../../../shared/plugins';
import { PluginConnection, type ConnectionEvents, type NoteAccess } from './connection';

/** Puerto de mentira: guarda lo que se envía al plugin. */
class FakePort {
  sent: Record<string, unknown>[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage(message: Record<string, unknown>): void {
    this.sent.push(message);
  }
  close(): void {
    this.onmessage = null;
  }
}

function connect(permissions: Permission[]) {
  const port = new FakePort();
  const notes = {
    list: vi.fn(() => ['a.md']),
    active: vi.fn(() => null),
    read: vi.fn(() => Promise.resolve('texto')),
    write: vi.fn(() => Promise.resolve()),
    create: vi.fn(() => Promise.resolve()),
  } satisfies NoteAccess;
  const events = {
    onCommand: vi.fn(),
    onView: vi.fn(),
    onProcessor: vi.fn(),
    onNotify: vi.fn(),
    onError: vi.fn(),
    onStuck: vi.fn(),
  } satisfies ConnectionEvents;
  const connection = new PluginConnection(
    { permissions },
    port as unknown as MessagePort,
    notes,
    events,
  );
  const receive = (data: unknown): void => port.onmessage?.({ data });
  const request = async (method: unknown, ...args: unknown[]): Promise<unknown> => {
    receive({ type: 'request', id: 1, method, args });
    await vi.waitFor(() => {
      expect(port.sent.at(-1)).toMatchObject({ type: 'answer' });
    });
    const { value, error } = port.sent.pop() ?? {};
    return error ?? value;
  };
  return { port, notes, events, connection, receive, request };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('permisos', () => {
  it('sin ellos no se lee ni se escribe nada', async () => {
    const { request, notes, connection, port, receive, events } = connect([]);
    for (const method of ['list', 'active', 'read']) {
      expect(await request(method, 'a.md')).toBe('permission-denied: notes:read');
    }
    for (const method of ['write', 'create']) {
      expect(await request(method, 'a.md', 'x', 'y')).toBe('permission-denied: notes:write');
    }
    for (const call of Object.values(notes)) expect(call).not.toHaveBeenCalled();
    connection.setActive('secreta.md');
    expect(await connection.process('<p>secreto</p>', 'secreta.md')).toBe('<p>secreto</p>');
    receive({ type: 'processor' });
    expect(events.onProcessor).not.toHaveBeenCalled();
    expect(JSON.stringify(port.sent)).not.toContain('secret');
  });

  it('cada uno da solo lo suyo', async () => {
    const { request, notes } = connect(['notes:read']);
    expect(await request('read', 'a.md')).toBe('texto');
    expect(await request('write', 'a.md', 'x', 'y')).toContain('permission-denied');
    expect(notes.write).not.toHaveBeenCalled();
  });

  it('rechaza métodos y argumentos raros', async () => {
    const { request, notes } = connect(['notes:read', 'notes:write']);
    for (const method of ['constructor', 'toString', 5, null]) {
      expect(await request(method)).toBe('unknown-method');
    }
    expect(await request('read', { path: 'a.md' })).toBe('invalid-arguments');
    // Sin el texto anterior no se sabe si se pisaría algo.
    expect(await request('write', 'a.md', 'x')).toBe('invalid-arguments');
    expect(notes.write).not.toHaveBeenCalled();
  });
});

it('limita lo que registra y lo que muestra', () => {
  const { receive, events } = connect([]);
  for (let i = 0; i < 80; i++) receive({ type: 'command', id: `c${i}`, name: 'x'.repeat(500) });
  receive({ type: 'command', id: 'c1', name: 'repetido' });
  receive({ type: 'view', id: 1, name: 'x' });
  for (const wrong of [null, 'a', 5, {}, { type: 'nada' }]) receive(wrong);
  receive({ type: 'notify', text: 'x'.repeat(5_000) });
  expect(events.onCommand).toHaveBeenCalledTimes(50);
  expect(events.onCommand).toHaveBeenCalledWith({ id: 'c0', name: 'x'.repeat(80) });
  expect(events.onView).not.toHaveBeenCalled();
  expect(events.onNotify).toHaveBeenCalledWith('x'.repeat(300));
});

it('para el plugin que deja de responder', async () => {
  vi.useFakeTimers();
  const { events, receive, connection } = connect(['notes:read']);
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(3_000);
    receive({ type: 'pong' });
  }
  expect(events.onStuck).not.toHaveBeenCalled();
  const pending = connection.process('<p>a</p>', 'a.md');
  vi.advanceTimersByTime(10_000);
  expect(events.onStuck).toHaveBeenCalledOnce();
  expect(await pending).toBe('<p>a</p>');
});
