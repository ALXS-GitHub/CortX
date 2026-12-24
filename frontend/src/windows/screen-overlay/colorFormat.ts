import { formatHex, formatHsl, formatHsv, formatOklch, formatRgb, type Rgb } from '@/components/utilities/lib/color';
import type { ColorFormat } from '@/lib/screenTools';

/** A colour as the picker copies it. */
export function formatColor(rgb: Rgb, format: ColorFormat, uppercase: boolean): string {
  switch (format) {
    case 'hex': {
      const hex = formatHex(rgb);
      return uppercase ? hex.toUpperCase() : hex;
    }
    case 'rgb':
      return formatRgb(rgb);
    case 'hsl':
      return formatHsl(rgb);
    case 'hsv':
      return formatHsv(rgb);
    case 'oklch':
      return formatOklch(rgb);
  }
}

