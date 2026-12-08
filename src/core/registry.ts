import { InputError } from './options.ts';
import type { Component, RenderContext, RenderResult } from './types.ts';
export class Registry {
  private readonly items = new Map<string, Component>();
  register(component: Component): this {
    if (!/^[a-z][a-z0-9-]*$/.test(component.id) || this.items.has(component.id)) throw new Error('Invalid or duplicate component: ' + component.id);
    this.items.set(component.id, component);
    return this;
  }
  get(id: string): Component | undefined { return this.items.get(id); }
  list(): readonly Component[] { return [...this.items.values()]; }
  async render(id: string, context: RenderContext): Promise<RenderResult> {
    const component = this.get(id);
    if (!component) throw new InputError('Unknown component');
    if (!component.formats.includes(context.options.format)) throw new InputError('Unsupported output format');
    if (component.requiresProfile && !context.options.username) throw new InputError('username is required');
    if (component.requiresProfile && !context.provider) throw new Error('GitHub data provider is not configured');
    return component.render(context);
  }
}
