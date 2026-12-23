import { describe, expect, it } from 'vitest';
import { isIpcChannel, parseIpcArgs } from './ipc';

describe('parseIpcArgs', () => {
  it('acepta argumentos válidos', () => {
    expect(parseIpcArgs('settings:get', [])).toEqual([]);
    expect(parseIpcArgs('settings:set-language', ['en'])).toEqual(['en']);
    expect(parseIpcArgs('vault:open-recent', ['/notas'])).toEqual(['/notas']);
  });

  it.each([
    ['idioma desconocido', 'settings:set-language', ['fr']],
    ['tipo incorrecto', 'vault:open-recent', [42]],
    ['ruta vacía', 'vault:open-recent', ['']],
    ['ruta con byte nulo', 'vault:forget-recent', ['/a\0b']],
    ['argumentos de menos', 'vault:open-recent', []],
    ['argumentos de más', 'settings:get', ['x']],
  ] as const)('rechaza: %s', (_case, channel, args) => {
    expect(() => parseIpcArgs(channel, [...args])).toThrow('invalid-request');
  });
});

describe('isIpcChannel', () => {
  it('solo reconoce los canales del contrato', () => {
    expect(isIpcChannel('vault:pick')).toBe(true);
    expect(isIpcChannel('fs:read')).toBe(false);
    expect(isIpcChannel('toString')).toBe(false);
  });
});
