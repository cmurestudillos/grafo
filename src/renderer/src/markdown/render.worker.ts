/** Interpreta las notas enormes en otro hilo: tardan cerca de un segundo. */
import { renderMarkdown, type HastRoot, type RenderLabels } from './render';

export interface RenderRequest {
  id: number;
  text: string;
  labels: RenderLabels;
}

export interface RenderReply {
  id: number;
  /** `null` si ha fallado. */
  tree: HastRoot | null;
}

self.onmessage = ({ data: { id, text, labels } }: MessageEvent<RenderRequest>) => {
  let tree: HastRoot | null = null;
  try {
    tree = renderMarkdown(text, labels);
  } catch (error) {
    console.error('[render]', error);
  }
  self.postMessage({ id, tree } satisfies RenderReply);
};
