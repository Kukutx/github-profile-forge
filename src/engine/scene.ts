export interface PixelScene {
  readonly width: number;
  readonly height: number;
  advance(seconds: number): void;
  render(): Uint32Array;
}
export type PixelSceneFactory = (seed:number)=>PixelScene;
