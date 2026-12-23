declare module 'jsfive' {
  export interface Dataset {
    value: ArrayLike<number> | null;
    attrs: Record<string, unknown>;
  }
  export class File {
    constructor(buffer: ArrayBuffer, filename?: string);
    get(name: string): Dataset | null;
  }
}
