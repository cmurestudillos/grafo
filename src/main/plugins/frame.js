/* global window, document, MessagePort */
/**
 * Se ejecuta dentro del marco de cada plugin, antes que su código. Ofrece `grafo`, que solo sabe
 * enviar mensajes: los permisos se comprueban fuera, en la interfaz de Grafo.
 */
(() => {
  'use strict';
  const commands = new Map();
  const views = new Map();
  const processors = [];
  const activeListeners = [];
  const waiting = new Map();
  let lastRequest = 0;
  let port = null;

  const send = (message) => port.postMessage(message);
  const report = (error) =>
    send({ type: 'error', message: String(error?.message ?? error).slice(0, 500) });
  const ask = (method, ...args) =>
    new Promise((resolve, reject) => {
      const id = ++lastRequest;
      waiting.set(id, { resolve, reject });
      send({ type: 'request', id, method, args });
    });
  const need = (value, kind, name) => {
    if (typeof value !== kind) throw new TypeError(`${name}: se esperaba ${kind}`);
  };

  const register = (type, items, method) => (item) => {
    need(item?.id, 'string', 'id');
    need(item.name, 'string', 'name');
    need(item[method], 'function', method);
    items.set(item.id, item);
    send({ type, id: item.id, name: item.name });
  };

  const grafo = {
    commands: { register: register('command', commands, 'run') },
    views: { register: register('view', views, 'render') },
    markdown: {
      registerPostProcessor(process) {
        need(process, 'function', 'process');
        processors.push(process);
        send({ type: 'processor' });
      },
    },
    notes: {
      list: () => ask('list'),
      active: () => ask('active'),
      read: (path) => ask('read', path),
      write: (path, text, previous) => ask('write', path, text, previous),
      create: (path, text = '') => ask('create', path, text),
      onActiveChange(listener) {
        need(listener, 'function', 'listener');
        activeListeners.push(listener);
      },
    },
    notify: (text) => send({ type: 'notify', text: String(text) }),
  };
  for (const part of Object.values(grafo)) Object.freeze(part);
  Object.defineProperty(window, 'grafo', { value: Object.freeze(grafo) });

  const attempt = async (action) => {
    try {
      return await action();
    } catch (error) {
      report(error);
      return undefined;
    }
  };

  const showView = (id) => {
    for (const container of document.querySelectorAll('[data-grafo-view]')) {
      container.hidden = container.dataset.grafoView !== id;
    }
    const isDrawn = [...document.querySelectorAll('[data-grafo-view]')].some(
      (container) => container.dataset.grafoView === id,
    );
    const view = views.get(id);
    if (isDrawn || !view) return;
    const container = document.createElement('div');
    container.dataset.grafoView = id;
    document.body.append(container);
    void attempt(() => view.render(container));
  };

  const process = async (html, path) => {
    let result = html;
    for (const processor of processors) {
      const next = await attempt(() => processor(result, { path }));
      if (typeof next === 'string') result = next;
    }
    return result;
  };

  const onMessage = ({ data }) => {
    switch (data.type) {
      case 'ping':
        send({ type: 'pong' });
        break;
      case 'theme': {
        const id = 'grafo-theme';
        const style = document.getElementById(id) ?? document.createElement('style');
        style.id = id;
        style.textContent = data.css;
        document.head.append(style);
        break;
      }
      case 'run':
        void attempt(() => commands.get(data.id)?.run());
        break;
      case 'show':
        showView(data.id);
        break;
      case 'active':
        for (const listener of activeListeners) void attempt(() => listener(data.path));
        break;
      case 'process':
        void process(data.html, data.path).then((html) =>
          send({ type: 'processed', id: data.id, html }),
        );
        break;
      case 'answer': {
        const request = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.error === undefined) request?.resolve(data.value);
        else request?.reject(new Error(data.error));
      }
    }
  };

  window.addEventListener('error', (event) => port && report(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => port && report(event.reason));
  window.addEventListener('message', function start(event) {
    if (event.source !== window.parent || !(event.ports[0] instanceof MessagePort)) return;
    window.removeEventListener('message', start);
    port = event.ports[0];
    port.onmessage = onMessage;
    const script = document.createElement('script');
    script.src = '/main.js';
    script.addEventListener('load', () => send({ type: 'ready' }));
    script.addEventListener('error', () => report('No se ha podido cargar main.js'));
    document.head.append(script);
  });
})();
