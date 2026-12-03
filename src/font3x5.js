// Tiny 3x5 digits for axis labels. Each glyph is 5 rows of 3 bits, MSB = left.
const DIGITS = {
  0: [0b111, 0b101, 0b101, 0b101, 0b111],
  1: [0b010, 0b110, 0b010, 0b010, 0b111],
  2: [0b111, 0b001, 0b111, 0b100, 0b111],
  3: [0b111, 0b001, 0b111, 0b001, 0b111],
  4: [0b101, 0b101, 0b111, 0b001, 0b001],
  5: [0b111, 0b100, 0b111, 0b001, 0b111],
  6: [0b111, 0b100, 0b111, 0b101, 0b111],
  7: [0b111, 0b001, 0b001, 0b001, 0b001],
  8: [0b111, 0b101, 0b111, 0b101, 0b111],
  9: [0b111, 0b101, 0b111, 0b001, 0b111],
};

export const TINY_HEIGHT = 5;
const ADVANCE = 4; // 3px glyph + 1px gap

export const tinyTextWidth = (text) => String(text).length * ADVANCE - 1;

// Draws digits only; other characters advance without drawing.
export function drawTinyText(fb, x, y, text, level) {
  let cx = x;
  for (const ch of String(text)) {
    const rows = DIGITS[ch];
    if (rows) {
      for (let r = 0; r < TINY_HEIGHT; r++) {
        for (let c = 0; c < 3; c++) {
          if (rows[r] & (0b100 >> c)) fb.setPixel(cx + c, y + r, level);
        }
      }
    }
    cx += ADVANCE;
  }
}
