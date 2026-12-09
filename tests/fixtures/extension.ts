import type { Component } from '../../src/core/types.ts';
import { svg, escapeXml } from '../../src/renderers/svg.ts';
/** A deliberately independent component exercising all supported parameter types. */
export function extensionFixture(): Component {
  return {
    id: 'extension-fixture',
    title: 'Extension fixture',
    category: 'future-feature',
    formats: ['svg'],
    requiresProfile: false,
    execution: 'pre-rendered',
    parameters: {
      offset: { type: 'integer', label: 'Signed offset', default: 0, min: -10, max: 10 },
      layout: { type: 'enum', label: 'Layout', default: 'compact', values: ['compact', 'wide'] },
      visible: { type: 'boolean', label: 'Visible', default: true },
      message: { type: 'string', label: 'Message', default: 'Future component', maxLength: 100 },
    },
    render({ options }) {
      const p = options.params!;
      return {
        contentType: 'image/svg+xml',
        body: svg(
          p.layout === 'wide' ? 320 : 160,
          80,
          'Extension fixture',
          '<text x="' +
            (20 + Number(p.offset)) +
            '" y="40" opacity="' +
            (p.visible ? 1 : 0) +
            '">' +
            escapeXml(String(p.message)) +
            '</text>',
        ),
      };
    },
  };
}
