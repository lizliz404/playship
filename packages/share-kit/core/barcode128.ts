/**
 * Clean-room Code 128-B encoder + Canvas2D bar renderer.
 *
 * The 11/13-module symbol table below is standards data (ISO/IEC 15417 /
 * Code 128), cross-checked against the MIT-licensed JsBarcode project
 * (`src/barcodes/CODE128/constants.js`, v3.12.3). Encoding, checksum and
 * drawing are implemented here from the specification; no JsBarcode code is
 * copied. See `THIRD-PARTY-LICENSES.txt` for the reference note.
 *
 * Code 128-B covers printable ASCII 32–126, which is exactly what our ASCII
 * receipt payload uses (`SIZZLE-MINIPAN-SP-92`).
 */

export const CODE128B_START = 104;
export const CODE128B_STOP = 106;
export const CODE128B_MODULO = 103;

/** 107 symbol patterns; each char is one module (1 = bar, 0 = space). */
export const CODE128B_PATTERNS: readonly string[] = [
  '11011001100',
  '11001101100',
  '11001100110',
  '10010011000',
  '10010001100',
  '10001001100',
  '10011001000',
  '10011000100',
  '10001100100',
  '11001001000',
  '11001000100',
  '11000100100',
  '10110011100',
  '10011011100',
  '10011001110',
  '10111001100',
  '10011101100',
  '10011100110',
  '11001110010',
  '11001011100',
  '11001001110',
  '11011100100',
  '11001110100',
  '11101101110',
  '11101001100',
  '11100101100',
  '11100100110',
  '11101100100',
  '11100110100',
  '11100110010',
  '11011011000',
  '11011000110',
  '11000110110',
  '10100011000',
  '10001011000',
  '10001000110',
  '10110001000',
  '10001101000',
  '10001100010',
  '11010001000',
  '11000101000',
  '11000100010',
  '10110111000',
  '10110001110',
  '10001101110',
  '10111011000',
  '10111000110',
  '10001110110',
  '11101110110',
  '11010001110',
  '11000101110',
  '11011101000',
  '11011100010',
  '11011101110',
  '11101011000',
  '11101000110',
  '11100010110',
  '11101101000',
  '11101100010',
  '11100011010',
  '11101111010',
  '11001000010',
  '11110001010',
  '10100110000',
  '10100001100',
  '10010110000',
  '10010000110',
  '10000101100',
  '10000100110',
  '10110010000',
  '10110000100',
  '10011010000',
  '10011000010',
  '10000110100',
  '10000110010',
  '11000010010',
  '11001010000',
  '11110111010',
  '11000010100',
  '10001111010',
  '10100111100',
  '10010111100',
  '10010011110',
  '10111100100',
  '10011110100',
  '10011110010',
  '11110100100',
  '11110010100',
  '11110010010',
  '11011011110',
  '11011110110',
  '11110110110',
  '10101111000',
  '10100011110',
  '10001011110',
  '10111101000',
  '10111100010',
  '11110101000',
  '11110100010',
  '10111011110',
  '10111101110',
  '11101011110',
  '11110101110',
  '11010000100',
  '11010010000',
  '11010011100',
  '1100011101011',
];

export interface Code128BEncoding {
  text: string;
  /** Data symbol values, excluding start/checksum/stop. */
  values: number[];
  checksum: number;
  /** One entry per module: 1 = bar, 0 = space (quiet zones excluded). */
  modules: Uint8Array;
  moduleCount: number;
}

export interface BarcodeLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  moduleWidth: number;
  moduleCount: number;
  quietZoneModules: number;
  checksum: number;
}

export interface Barcode2DContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
}

export function encodeCode128B(text: string): Code128BEncoding {
  if (text.length === 0) {
    throw new RangeError('Code128B requires at least one character');
  }
  const values: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) {
      throw new RangeError(
        `Code128B only supports printable ASCII (32–126); got U+${code.toString(16)} at index ${i}`
      );
    }
    values.push(code - 32);
  }

  let checksum = CODE128B_START;
  for (let i = 0; i < values.length; i += 1) {
    checksum += values[i] * (i + 1);
  }
  checksum %= CODE128B_MODULO;

  const symbols = [CODE128B_START, ...values, checksum, CODE128B_STOP];
  const patterns = symbols.map((value) => CODE128B_PATTERNS[value]);
  const bits = patterns.join('');
  const modules = new Uint8Array(bits.length);
  for (let i = 0; i < bits.length; i += 1) {
    modules[i] = bits.charCodeAt(i) === 49 ? 1 : 0;
  }

  return {
    text,
    values,
    checksum,
    modules,
    moduleCount: modules.length,
  };
}

/**
 * Draws a Code 128-B barcode, including a standard 10-module quiet zone on
 * each side. Bars snap to device pixels so they never smear at small sizes.
 */
export function drawCode128B(
  ctx: Barcode2DContext,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { quietZoneModules?: number; color?: string } = {}
): BarcodeLayout {
  const quietZoneModules = options.quietZoneModules ?? 10;
  const encoding = encodeCode128B(text);
  const totalModules = encoding.moduleCount + quietZoneModules * 2;
  const moduleWidth = width / totalModules;

  ctx.fillStyle = options.color ?? '#211c18';

  let moduleIndex = quietZoneModules;
  let runStart = -1;
  const flush = (endExclusive: number): void => {
    if (runStart < 0) return;
    const x0 = x + Math.round(runStart * moduleWidth);
    const x1 = x + Math.round(endExclusive * moduleWidth);
    if (x1 > x0) ctx.fillRect(x0, y, x1 - x0, height);
    runStart = -1;
  };

  for (let i = 0; i < encoding.modules.length; i += 1) {
    const isBar = encoding.modules[i] === 1;
    if (isBar && runStart < 0) runStart = moduleIndex;
    if (!isBar) flush(moduleIndex);
    moduleIndex += 1;
  }
  flush(moduleIndex);

  return {
    x,
    y,
    width,
    height,
    moduleWidth,
    moduleCount: encoding.moduleCount,
    quietZoneModules,
    checksum: encoding.checksum,
  };
}
