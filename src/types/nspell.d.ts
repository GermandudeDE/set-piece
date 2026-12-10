declare module "nspell" {
  export interface Speller {
    correct(word: string): boolean;
    suggest(word: string): string[];
    spell(word: string): { correct: boolean; forbidden: boolean; warn: boolean };
    add(word: string, model?: string): Speller;
    remove(word: string): Speller;
    wordCharacters(): string;
  }
  export default function nspell(
    aff: string | Uint8Array,
    dic?: string | Uint8Array
  ): Speller;
}