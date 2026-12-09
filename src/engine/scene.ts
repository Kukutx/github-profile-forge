export interface PixelScene {
  readonly width: number;
  readonly height: number;
  advance(seconds: number): void;
  render(): Uint32Array;
  /** Optional mask for white pixels that belong to the unpainted background. */
  backgroundMask?(): Uint8Array;
}
export type PixelSceneFactory = (seed: number) => PixelScene;
