/** Capturas de la web (`docs/`), con una bóveda de ejemplo: `node scripts/screenshots.mjs`. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { _electron as electron } from '@playwright/test';

const OUTPUT = 'docs/assets/screenshots';
const NOTES = {
  'Proyectos/Huerto urbano.md': `---
estado: en marcha
inicio: 2026-03-01
tags: [proyecto/huerto, casa]
---

# Huerto urbano

Convertir la terraza en un huerto pequeño. Las ideas salen de [[La huerta en casa]] y el calendario está en [[Calendario de siembra]].

> [!tip] Empezar con poco
> Tres mesas de cultivo bastan para el primer año.

## Tareas

- [x] Medir la terraza
- [x] Comprar [[Sustrato]]
- [ ] Plantar los [[Tomates]]
- [ ] Montar el [[Riego por goteo]]

## Agua necesaria

| Cultivo | Litros al día | Mesas |
| --- | --- | --- |
| [[Tomates]] | 2 | 2 |
| [[Albahaca]] | 0,5 | 1 |

El gasto semanal es $7 \\cdot (2 \\cdot 2 + 0{,}5) = 31{,}5$ litros.
`,
  'Proyectos/Calendario de siembra.md':
    '# Calendario de siembra\n\n- Marzo: [[Tomates]] en semillero\n- Abril: [[Albahaca]]\n- Mayo: [[Lechugas]] y [[Riego por goteo]]\n\nParte de [[Huerto urbano]]. #proyecto/huerto\n',
  'Cultivos/Tomates.md':
    '# Tomates\n\nNecesitan sol, [[Sustrato]] rico y [[Riego por goteo]]. Van bien con [[Albahaca]].\n\nPlantar cuando pase el frío. #cultivo/fruto\n',
  'Cultivos/Albahaca.md':
    '# Albahaca\n\nBuena compañera de los [[Tomates]]. Plantar en abril. #cultivo/hoja\n',
  'Cultivos/Lechugas.md':
    '# Lechugas\n\nPlantar cada quince días para tener siempre. Comparten mesa con [[Rabanitos]]. #cultivo/hoja\n',
  'Cultivos/Rabanitos.md':
    '# Rabanitos\n\nListos en un mes, junto a las [[Lechugas]]. #cultivo/raíz\n',
  'Técnicas/Riego por goteo.md':
    '# Riego por goteo\n\nAhorra agua en los [[Tomates]] y las [[Lechugas]]. #técnica\n',
  'Técnicas/Sustrato.md': '# Sustrato\n\nMezcla de fibra de coco y [[Compost]]. #técnica\n',
  'Técnicas/Compost.md':
    '# Compost\n\nCon los restos de la cocina. Alimenta el [[Sustrato]]. #técnica #casa\n',
  'Lecturas/La huerta en casa.md':
    '# La huerta en casa\n\nNotas sobre [[Compost]], [[Riego por goteo]] y cuándo plantar. Base de [[Huerto urbano]]. #lectura\n',
  'Diario/2026-05-04.md':
    '# 4 de mayo\n\nHoy he revisado el [[Huerto urbano]] y los [[Tomates]]. Falta plantar las [[Lechugas]].\n',
  'Plan de la terraza.canvas': JSON.stringify({
    nodes: [
      {
        id: 'g',
        type: 'group',
        x: -40,
        y: -60,
        width: 660,
        height: 330,
        label: 'Primavera',
        color: '4',
      },
      {
        id: 'a',
        type: 'text',
        x: 0,
        y: 0,
        width: 260,
        height: 110,
        color: '4',
        text: '## Mesa 1\nTomates y albahaca, al sol',
      },
      {
        id: 'b',
        type: 'text',
        x: 0,
        y: 140,
        width: 260,
        height: 100,
        color: '5',
        text: '## Mesa 2\nLechugas, a media sombra',
      },
      { id: 'c', type: 'file', x: 340, y: 0, width: 250, height: 240, file: 'Cultivos/Tomates.md' },
      {
        id: 'd',
        type: 'file',
        x: 720,
        y: -60,
        width: 280,
        height: 180,
        file: 'Técnicas/Riego por goteo.md',
      },
      {
        id: 'e',
        type: 'text',
        x: 720,
        y: 170,
        width: 280,
        height: 100,
        color: '2',
        text: '**Pendiente:** medir la presión del grifo',
      },
    ],
    edges: [
      { id: '1', fromNode: 'a', fromSide: 'right', toNode: 'c', toSide: 'left' },
      { id: '2', fromNode: 'c', fromSide: 'right', toNode: 'd', toSide: 'left', label: 'necesita' },
      { id: '3', fromNode: 'd', fromSide: 'bottom', toNode: 'e', toSide: 'top', color: '2' },
    ],
  }),
};

const folder = await mkdtemp(join(tmpdir(), 'grafo-capturas-'));
const vault = join(folder, 'Mi huerto');
const userData = join(folder, 'user-data');
for (const [path, text] of Object.entries(NOTES)) {
  await mkdir(dirname(join(vault, path)), { recursive: true });
  await writeFile(join(vault, path), text);
}
await mkdir(userData);
await mkdir(OUTPUT, { recursive: true });
await writeFile(
  join(userData, 'settings.json'),
  JSON.stringify({
    language: 'es',
    recentVaults: [{ path: vault, name: 'Mi huerto', lastOpened: 1 }],
  }),
);

const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, GRAFO_USER_DATA: userData },
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10_000);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800);
  });
  const shot = async (name) => {
    await page.mouse.move(640, 799);
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUTPUT, `${name}.png`), scale: 'css' });
  };
  const open = async (name) => {
    await page.keyboard.press('ControlOrMeta+o');
    await page.keyboard.type(name);
    await page.locator('.palette [aria-selected=true]', { hasText: name }).waitFor();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
  };
  const run = async (command) => {
    await page.keyboard.press('ControlOrMeta+p');
    await page.keyboard.type(command);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
  };

  await page.getByRole('button', { name: /^Mi huerto/ }).click();
  for (const name of ['Cultivos', 'Proyectos', 'Técnicas']) {
    await page.getByRole('treeitem', { name, exact: true }).click();
  }
  await open('Huerto urbano');
  await shot('01-nota');

  await page.keyboard.press('ControlOrMeta+g');
  await page.waitForTimeout(5_000);
  await page.getByRole('button', { name: 'Acercar' }).click();
  await shot('02-grafo');

  await open('Plan de la terraza');
  await page.waitForTimeout(500);
  await shot('03-canvas');

  await open('Tomates');
  await run('Dividir a la derecha');
  await open('Calendario de siembra');
  await run('Ver la nota en modo lectura');
  await shot('04-paneles');

  await page.keyboard.press('ControlOrMeta+Shift+f');
  await page.keyboard.type('plantar -tag:lectura');
  await page.waitForTimeout(600);
  await shot('05-busqueda');

  await page.emulateMedia({ colorScheme: 'dark' });
  await run('Ver notas y carpetas');
  await open('Huerto urbano');
  await shot('06-oscuro');
} finally {
  await app.close();
  await rm(folder, { recursive: true, force: true });
}
