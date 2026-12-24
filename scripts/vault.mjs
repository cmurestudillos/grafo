/** Crea una bóveda sintética, siempre igual: `node scripts/vault.mjs <carpeta> [notas]`. */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const WORDS =
  'casa viaje proyecto idea libro tiempo ciudad trabajo música historia ciencia camino memoria luz agua tierra palabra número forma sistema cambio razón ejemplo semana reunión plan tarea nota mundo parte'.split(
    ' ',
  );
const TAGS = ['trabajo', 'personal', 'proyecto/alfa', 'proyecto/beta', 'lectura', 'pendiente'];
const NOTES_PER_FOLDER = 100;

/** Números pseudoaleatorios con semilla: dos mediciones usan la misma bóveda. */
function createRandom(seed) {
  let state = seed;
  return (max) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * max);
  };
}

export const noteName = (index) => `Nota ${String(index).padStart(5, '0')}`;
export const folderOf = (index) =>
  `Carpeta ${String(Math.floor(index / NOTES_PER_FOLDER)).padStart(3, '0')}`;

export function noteText(index, count) {
  const random = createRandom(index + 1);
  const sentence = (length) => Array.from({ length }, () => WORDS[random(WORDS.length)]).join(' ');
  const paragraphs = Array.from({ length: 4 + random(8) }, () => {
    const link = `[[${noteName(random(count))}]]`;
    return `${sentence(30 + random(40))} ${random(3) === 0 ? link : ''} ${sentence(10)}.`;
  });
  return [
    `---\ntags: [${TAGS[random(TAGS.length)]}]\nestado: ${WORDS[random(WORDS.length)]}\n---`,
    `# ${noteName(index)}`,
    paragraphs[0],
    `## ${sentence(3)}`,
    ...paragraphs.slice(1),
    `- [ ] ${sentence(5)}\n- [x] ${sentence(4)}`,
  ].join('\n\n');
}

/** Nota de unos 320 KB con 4.000 tablas y 4.000 fórmulas. */
export function hugeNote() {
  const parts = ['# Nota enorme'];
  for (let i = 0; i < 4_000; i++) {
    if (i % 100 === 0) parts.push(`## Sección ${i / 100}`);
    parts.push(`| a | b |\n| - | - |\n| ${i} | tabla |`);
    parts.push(`Fórmula ${i}: $x^2 + \\frac{1}{${i + 1}}$ y texto.`);
  }
  parts.push('Última línea de la nota enorme.');
  return parts.join('\n\n');
}

export async function createVault(folder, count = 10_000) {
  if (existsSync(folder)) throw new Error(`Ya existe: ${folder}`);
  const folders = Array.from({ length: Math.ceil(count / NOTES_PER_FOLDER) }, (_, index) =>
    folderOf(index * NOTES_PER_FOLDER),
  );
  await Promise.all(folders.map((name) => mkdir(join(folder, name), { recursive: true })));
  for (let start = 0; start < count; start += 200) {
    const indexes = Array.from({ length: Math.min(200, count - start) }, (_, i) => start + i);
    await Promise.all(
      indexes.map((index) =>
        writeFile(join(folder, folderOf(index), `${noteName(index)}.md`), noteText(index, count)),
      ),
    );
  }
  await writeFile(join(folder, 'Enorme.md'), hugeNote());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , folder, count] = process.argv;
  if (!folder) throw new Error('Uso: node scripts/vault.mjs <carpeta> [notas]');
  await createVault(folder, count === undefined ? undefined : Number(count));
}
