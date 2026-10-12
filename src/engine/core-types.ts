// Минимальный тип того, что отдаёт createFFmpegCore() из @ffmpeg/core-st 0.11.

export interface EmscriptenFS {
  writeFile(path: string, data: Uint8Array): void;
  readFile(path: string): Uint8Array;
  readdir(path: string): string[];
  unlink(path: string): void;
}

export interface FFmpegCore {
  FS: EmscriptenFS;
  _main(argc: number, argv: number): number;
  stackSave(): number;
  stackRestore(ptr: number): void;
  stackAlloc(size: number): number;
  stringToUTF8(str: string, ptr: number, max: number): void;
  lengthBytesUTF8(str: string): number;
  setValue(ptr: number, value: number, type: string): void;
}

export interface CoreOptions {
  print: (line: string) => void;
  printErr: (line: string) => void;
  locateFile?: (path: string) => string;
  wasmBinary?: ArrayBuffer | Uint8Array;
  instantiateWasm?: (
    imports: WebAssembly.Imports,
    ok: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ) => object;
}

export type CreateFFmpegCore = (opts: CoreOptions) => Promise<FFmpegCore>;
