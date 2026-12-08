export type Format = 'svg' | 'png' | 'gif';
export type ThemeName = 'light' | 'dark';
export interface ContributionDay { date: string; count: number }
export interface ProfileData {
  login: string;
  total: number;
  days: readonly ContributionDay[];
  followers: number;
  repositories: number;
  stars: number;
}
export interface DataProvider {
  profile(username: string): Promise<ProfileData>;
}
export interface RenderOptions {
  username?: string;
  theme: ThemeName;
  format: Format;
  seed: number;
  frames: number;
}
export interface RenderContext { options: RenderOptions; provider?: DataProvider }
export interface RenderResult { contentType: string; body: Uint8Array | string }
export interface Component {
  readonly id: string;
  readonly title: string;
  readonly formats: readonly Format[];
  readonly requiresProfile: boolean;
  render(context: RenderContext): Promise<RenderResult> | RenderResult;
}
