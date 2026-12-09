import { IconLibrary } from '@/utils/icons';
import { describe, expect, it } from 'vitest';

describe('IconLibrary', () => {
  const defaultColor = 'currentColor';
  const disabledColor = 'currentColor';
  const defaultWidthStr = 'width="18"';
  const defaultHeightStr = 'height="18"';

  it('should return modified SVG string with correct size and color for md primary default', () => {
    const result = IconLibrary('github', 'md', 'primary', 'default');

    expect(result).toContain(defaultWidthStr);
    expect(result).toContain(defaultHeightStr);
    expect(result).toContain(`fill="${defaultColor}"`);
  });

  it('should return modified SVG string with correct size and color for lg secondary disabled', () => {
    const result = IconLibrary('github', 'lg', 'secondary', 'disabled');

    expect(result).toContain('width="24"');
    expect(result).toContain('height="24"');
    expect(result).toContain(`fill="${disabledColor}"`);
  });

  it('should throw error for non-existent icon', () => {
    expect(() =>
      IconLibrary('nonexistent', 'md', 'primary', 'default')
    ).toThrow('Icon nonexistent not found');
  });

  it('should correctly replace all color and size attributes', () => {
    const result = IconLibrary('download', 'md', 'primary', 'default');
    const colorMatches = result.match(new RegExp(`fill="${defaultColor}"`, 'g')) || [];

    expect(colorMatches.length).toBe(2);
    expect(result).toContain(defaultWidthStr);
    expect(result).toContain(defaultHeightStr);
  });

  it('should convert stroke colors to currentColor for stroke-based icons', () => {
    const clock = IconLibrary('clock', 'md', 'secondary', 'default');
    const share = IconLibrary('share', 'md', 'secondary', 'default');

    expect(clock).toContain('stroke="currentColor"');
    expect(clock).not.toContain('stroke="#000000"');
    expect(share).toContain('stroke="currentColor"');
    expect(share).toContain('fill="currentColor"');
  });

  it('should provide a cross icon for dialogs', () => {
    const cross = IconLibrary('x', 'lg', 'secondary', 'default');

    expect(cross).toContain('fill="currentColor"');
    expect(cross).toContain('width="24"');
    expect(cross).toContain('height="24"');
  });
});
