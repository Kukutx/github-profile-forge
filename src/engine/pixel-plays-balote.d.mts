export interface BaloteScene {
  readonly width: number;
  readonly height: number;
  advance(seconds: number): void;
  render(): Uint32Array;
}
export function createBalote(seed?: number): BaloteScene;
