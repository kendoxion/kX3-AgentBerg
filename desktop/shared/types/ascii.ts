export type CustomAsciiPaletteMode = "truecolor" | "mono" | "crimson" | "mentalist" | "matrix";
export type CustomAsciiCharset = "detailed" | "blocks" | "minimal" | "edges";

export interface CustomAsciiArt {
  id: string;
  name: string;
  updatedAt: number;
  cols: number;
  rows: number;
  asciiRows: string[];
  colorRows: string[];
  cliCols: number;
  cliRows: number;
  cliAsciiRows: string[];
  cliColorRows: string[];
  paletteMode: CustomAsciiPaletteMode;
  charset: CustomAsciiCharset;
  contrast: number;
}
