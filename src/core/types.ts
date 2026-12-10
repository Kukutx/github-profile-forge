export type Format = 'svg' | 'png' | 'gif';
export const formats = ['svg', 'png', 'gif'] as const;
/**
 * Most days a contribution calendar may hold: 54 weeks. GitHub's rolling year starts on the Sunday before
 * the date one year ago, so it holds 366 to 372 days depending on the weekday.
 */
export const MAX_CALENDAR_DAYS = 54 * 7;
import type { ThemeName } from '../themes/catalog.ts';
export type { ThemeName } from '../themes/catalog.ts';
export { themeNames } from '../themes/catalog.ts';
export interface ContributionDay {
  date: string;
  count: number;
  level?: 0 | 1 | 2 | 3 | 4;
}
/** Contribution totals by kind for the same period as the calendar. Optional for other providers. */
export interface ContributionSummary {
  commits: number;
  pullRequests: number;
  issues: number;
  reviews: number;
  /** Contributions to private repositories, when the user shares them as anonymous counts. */
  private: number;
}
export interface CalendarData {
  login: string;
  total: number;
  days: readonly ContributionDay[];
  year?: number;
  summary?: ContributionSummary;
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
/** Data a component reads; the registry checks each need against what providers can supply. */
export type DataNeed = 'calendar' | 'overview';
export interface DataProvider extends DataSource {
  profile(username: string): Promise<ProfileData>;
  /** Whether every need is already held in memory, so rendering would not contact the source. */
  ready?(needs: readonly DataNeed[], username: string, year?: number): boolean;
}
export type ParameterValue = string | number | boolean;
/** Groups let the gallery and documentation present content options before styling options. */
export type ParameterGroup = 'content' | 'style';
interface ParameterBase {
  label: string;
  group?: ParameterGroup;
  /** Output formats the parameter affects; with any other format it is ignored. Default: all. */
  formats?: readonly Format[];
}
export type ParameterSpec =
  | (ParameterBase & { type: 'integer'; default: number; min: number; max: number })
  /**
   * One of the values. With match 'language' the values are BCP 47 language tags, and a request also
   * matches another spelling, region or script of the same language (see matchLanguage).
   */
  | (ParameterBase & { type: 'enum'; default: string; values: readonly string[]; match?: 'language' })
  | (ParameterBase & { type: 'boolean'; default: boolean })
  | (ParameterBase & { type: 'string'; default: string; maxLength: number; pattern?: string })
  /** A hex color: '' keeps the theme color; values normalize to lowercase rrggbb or rrggbbaa. */
  | (ParameterBase & { type: 'color'; default: string })
  /** A subset of values, written comma-separated; values normalize to declaration order. */
  | (ParameterBase & { type: 'set'; default: string; values: readonly string[] });
/** A theme name, or 'auto' for SVG that follows the viewer's light or dark color scheme. */
export type ThemeMode = ThemeName | 'auto';
export interface RenderOptions {
  username?: string;
  theme: ThemeMode;
  format: Format;
  seed: number;
  frames: number;
  params?: Readonly<Record<string, ParameterValue>>;
}
/** Options a component receives: the registry resolves 'auto' into concrete light and dark renders. */
export interface ResolvedOptions extends RenderOptions {
  theme: ThemeName;
}
export interface RenderContext {
  options: ResolvedOptions;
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
  readonly dataNeeds?: readonly DataNeed[];
  readonly dimensions?: { width: number; height: number };
  readonly revision?: number;
  readonly cacheMaxAgeSeconds?: number;
  readonly edgeCache?: boolean;
  render(context: RenderContext): Promise<RenderResult> | RenderResult;
}
