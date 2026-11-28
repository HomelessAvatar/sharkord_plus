import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isHardwareEncoder } from '../stats-popover';
import { StatsRow } from '../stats-popover/parts';

describe('isHardwareEncoder', () => {
  test('recognizes hardware encoders', () => {
    expect(
      isHardwareEncoder(
        'MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT)'
      )
    ).toBe(true);
    expect(isHardwareEncoder('D3D12VideoEncodeAccelerator')).toBe(true);
    expect(isHardwareEncoder('D3D11VideoDecoder')).toBe(true);
  });

  test('recognizes software encoders', () => {
    expect(isHardwareEncoder('OpenH264')).toBe(false);
    expect(isHardwareEncoder('libaom')).toBe(false);
    expect(isHardwareEncoder('libvpx')).toBe(false);
  });

  test('returns null for unknown encoders', () => {
    expect(isHardwareEncoder('UnknownCustomEncoder')).toBeNull();
  });
});

describe('StatsRow', () => {
  test('truncates long string values with title tooltip while keeping label unshrunk', () => {
    const encoderValue =
      'GPU (MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT))';
    const html = renderToStaticMarkup(
      createElement(StatsRow, {
        label: 'Encoder',
        value: encoderValue,
        tone: 'good'
      })
    );

    expect(html).toContain('class="shrink-0 text-muted-foreground">Encoder<');
    expect(html).toContain('min-w-0');
    expect(html).toContain('truncate');
    expect(html).toContain('text-right');
    expect(html).toContain(`title="${encoderValue}"`);
    expect(html).not.toContain('class="shrink-0 tabular-nums');
  });

  test('omits title attribute when value is not a string', () => {
    const html = renderToStaticMarkup(
      createElement(StatsRow, {
        label: 'Custom',
        value: createElement('strong', null, '123')
      })
    );

    expect(html).not.toContain('title=');
    expect(html).toContain('<strong>123</strong>');
  });
});
