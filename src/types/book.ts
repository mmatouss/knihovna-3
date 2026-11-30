export interface Book {
  id: string;
  /** ISBN bez pomlček; prázdný řetězec = kniha nemá ISBN (zapsaná ručně). */
  isbn: string;
  title: string;
  authors: string[];
  publisher?: string;
  publishedDate?: string;
  description?: string;
  coverUrl?: string;
  pageCount?: number;
  categories?: string[];
  /** Jazyk knihy jako kód ISO 639-1, např. „cs“, „en“. */
  language?: string;
  /** Odkud jsou údaje, např. „Obálky knih, Google Books“. */
  source?: string;
  addedAt: string;
  notes?: string;
  /** Označení vydání, např. „2. vydání“ nebo „brožované“. */
  edition?: string;
  /** Počet výtisků v knihovně (chybí = 1). */
  copies?: number;
  /** Údaje o knize se nepodařilo najít v databázích – je potřeba je doplnit ručně. */
  metadataMissing?: boolean;
  /** Regál, ve kterém kniha stojí (id z `Shelf`); chybí = bez regálu. */
  shelfId?: string;
}

/** Regál / kategorie, do které knihovník řadí knihy (např. „Pohádky“, „Regál A“). */
export interface Shelf {
  id: string;
  name: string;
  /** Barva štítku (hex), aby šel regál rychle poznat. */
  color: string;
  createdAt: string;
}

export interface ScanRecord {
  id: string;
  isbn: string;
  scannedAt: string;
  status: 'added' | 'duplicate' | 'error';
  bookTitle?: string;
  bookId?: string;
  bookCoverUrl?: string;
}

export type ScanMode = 'overview' | 'camera' | 'manual' | 'shelves' | 'list';

/** Jedna naskenovaná kniha v režimu rychlého skenování. */
export interface BatchItem {
  id: string;
  isbn: string;
  /**
   * pending  = hledá se v databázích
   * added    = nová kniha uložena
   * copy     = kniha už v knihovně byla → přidán další výtisk
   * skipped  = kniha už v knihovně byla → přeskočeno
   * notFound = uloženo, ale údaje se nenašly (doplnit ručně)
   * moved    = kniha už v knihovně byla → přesunuta do regálu vybraného ve skeneru
   * notIsbn  = čárový kód nebyl ISBN (např. 859… na časopisu)
   * error    = chyba
   */
  status: 'pending' | 'added' | 'copy' | 'skipped' | 'notFound' | 'moved' | 'notIsbn' | 'error';
  bookId?: string;
  title?: string;
  authors?: string[];
  coverUrl?: string;
  scannedAt: number;
  /** Akce byla vrácena zpět. */
  undone?: boolean;
  /** U přesunu do regálu: kde kniha stála předtím (kvůli vrácení zpět). */
  prevShelfId?: string;
  /** Název regálu, do kterého se kniha přesunula. */
  shelfName?: string;
}
