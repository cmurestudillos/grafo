/** Mensajes entre la ventana y el hilo que calcula las posiciones. */
import type { Forces } from '../../../shared/graph';

export type ForcesRequest =
  | {
      type: 'graph';
      /** `x, y` de cada nodo, seguidos. */
      positions: Float32Array;
      links: [number, number][];
      forces: Forces;
      /** Cuánto se pueden mover, de 0 a 1: poco si casi todo estaba ya colocado. */
      heat: number;
    }
  | { type: 'forces'; forces: Forces }
  /** El usuario arrastra un nodo. */
  | { type: 'hold'; node: number; x: number; y: number }
  | { type: 'release'; node: number };

/** Posiciones nuevas, en el mismo formato que `positions`. */
export type ForcesReply = Float32Array;
