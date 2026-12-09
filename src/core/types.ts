export type Format = 'svg' | 'png' | 'gif';
export const formats = ['svg', 'png', 'gif'] as const;
import type { ThemeName } from '../themes/catalog.ts';
export type { ThemeName } from '../themes/catalog.ts';
export { themeNames } from '../themes/catalog.ts';
export interface ContributionDay {
  date: string;
  count: number;
  level?: 0 | 1 | 2 | 3 | 4;
}
export interface CalendarData {
  login: string;
  total: number;
  days: readonly ContributionDay[];
  year?: number;
}
export interface LanguageCount {
  name: string;
  repositories: number;
  color?: string;
}
export interface OverviewData {
  login: string;
  followers: number;
  repositories: number;
  stars: number;
  languages?: readonly LanguageCount[];
}
export interface ProfileData extends CalendarData, OverviewData {}
export interface DataSource {
  profile?(username: string): Promise<ProfileData>;
  calendar?(username: string, year?: number): Promise<CalendarData>;
  overview?(username: string): Promise<OverviewData>;
}
export interface DataProvider extends DataSource {
  profile(username: string): Promise<ProfileData>;
}
export type ParameterValue = string | number | boolean;
export type ParameterSpec =
  | { type: 'integer'; label: string; default: number; min: number; max: number }
  | { type: 'enum'; label: string; default: string; values: readonly string[] }
  | { type: 'boolean'; label: string; default: boolean }
  | { type: 'string'; label: string; default: string; maxLength: number; pattern?: string };
export interface RenderOptions {
  username?: string;
  theme: ThemeName;
  format: Format;
  seed: number;
  frames: number;
  params?: Readonly<Record<string, ParameterValue>>;
}
export interface RenderContext {
  options: RenderOptions;
  provider?: DataProvider;
}
export interface RenderResult {
  contentType: string;
  body: Uint8Array<ArrayBuffer> | string;
}
export interface Component {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly category?: string;
  readonly formats: readonly Format[];
  readonly defaultFormat?: Format;
  readonly previewFormat?: Format;
  readonly requiresProfile: boolean;
  readonly parameters?: Readonly<Record<string, ParameterSpec>>;
  readonly execution?: 'dynamic' | 'pre-rendered' | 'compute';
  readonly dataNeeds?: readonly ('calendar' | 'overview')[];
  readonly dimensions?: { width: number; height: number };
  readonly revision?: number;
  readonly cacheMaxAgeSeconds?: number;
  readonly edgeCache?: boolean;
  render(context: RenderContext): Promise<RenderResult> | RenderResult;
}
