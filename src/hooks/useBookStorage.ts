import { useState, useEffect, useRef } from 'react';
import type { Book, ScanRecord } from '../types/book';
import { isbnKey, normalizeIsbn } from '../utils/isbn';

const BOOKS_STORAGE_KEY = 'librarian_app_books_v1';
const HISTORY_STORAGE_KEY = 'librarian_app_scan_history_v1';
/** Id smazaných knih – aby je slučování mezi záložkami nevrátilo zpátky. */
const DELETED_STORAGE_KEY = 'librarian_app_deleted_v1';
const MAX_DELETED = 1000;

function loadDeleted(): Set<string> {
  return new Set(loadList<string>(DELETED_STORAGE_KEY));
}

function saveDeleted(ids: Set<string>) {
  try {
    localStorage.setItem(DELETED_STORAGE_KEY, JSON.stringify([...ids].slice(-MAX_DELETED)));
  } catch {
    /* nevadí – jde jen o pojistku pro slučování */
  }
}

/**
 * Sloučí seznam z úložiště (`stored`, může být od jiné záložky) s tím, co má
 * tahle záložka (`mine`): nic se neztratí. Knihy, které jsou jen u nás
 * (a nebyly smazány), se doplní. U knihy v obou seznamech platí verze z úložiště.
 */
function mergeBooks(stored: Book[], mine: Book[], deleted: Set<string>): Book[] {
  const ids = new Set(stored.map((b) => b.id));
  const missing = mine.filter((b) => !ids.has(b.id) && !deleted.has(b.id));
  if (missing.length === 0) return stored;
  // Doplněné knihy zařadíme podle data přidání (seznam je od nejnovější).
  return [...missing, ...stored].sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? ''));
}

/** Načte seznam z úložiště; poškozená nebo chybějící data = prázdný seznam. */
function loadList<T>(key: string): T[] {
  try {
    const saved = localStorage.getItem(key);
    const parsed: unknown = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (e) {
    console.error(`Nepodařilo se načíst ${key}:`, e);
    return [];
  }
}

export function useBookStorage() {
  const [books, setBooks] = useState<Book[]>(() => loadList<Book>(BOOKS_STORAGE_KEY));
  const [scanHistory, setScanHistory] = useState<ScanRecord[]>(() => loadList<ScanRecord>(HISTORY_STORAGE_KEY));
  /**
   * Knihovnu se nepodařilo uložit (typicky je plná paměť prohlížeče – asi 5 MB,
   * hlavně kvůli fotkám obálek). Bez upozornění by se změny po zavření ztratily.
   */
  const [saveFailed, setSaveFailed] = useState(false);
  // Poslední zápis do úložiště se povedl (úložiště = aktuální stav).
  const lastSaveOk = useRef(true);

  // Poslední známý seznam knih (stav Reactu se mění až po vykreslení).
  const booksRef = useRef(books);

  /** Zapíše seznam do prohlížeče; vrátí, jestli se to povedlo. */
  const writeBooks = (list: Book[]): boolean => {
    try {
      localStorage.setItem(BOOKS_STORAGE_KEY, JSON.stringify(list));
      lastSaveOk.current = true;
      return true;
    } catch (e) {
      console.error('Knihovnu se nepodařilo uložit:', e);
      lastSaveOk.current = false;
      return false;
    }
  };

  /**
   * Aktuální knihy: z úložiště, pokud do něj ukládání funguje (může v něm být
   * i změna z jiné záložky); jinak stav aplikace – při plné paměti je
   * v úložišti starší verze a neuložené změny by se ztratily.
   */
  function latestBooks(): Book[] {
    if (!lastSaveOk.current) return booksRef.current;
    try {
      if (localStorage.getItem(BOOKS_STORAGE_KEY) !== null) {
        return mergeBooks(loadList<Book>(BOOKS_STORAGE_KEY), booksRef.current, loadDeleted());
      }
    } catch {
      /* úložiště nedostupné */
    }
    return booksRef.current;
  }

  /**
   * Každá změna knih: přečíst aktuální uložený stav → upravit → hned uložit,
   * vše v jednom kroku. Když je aplikace otevřená ve dvou záložkách, jedna tak
   * nepřepíše knihu, kterou druhá právě uložila.
   */
  const updateBooks = (fn: (current: Book[]) => Book[]) => {
    const next = fn(latestBooks());
    booksRef.current = next;
    setSaveFailed(!writeBooks(next));
    setBooks(next);
  };

  // Uložení i pro změny, které nejdou přes updateBooks (např. smazání všeho).
  useEffect(() => {
    booksRef.current = books;
    const ok = writeBooks(books);
    // Výsledek zápisu do prohlížeče (vnější systém) musíme ukázat v aplikaci.
    // oxlint-disable-next-line react/set-state-in-effect
    setSaveFailed(!ok);
  }, [books]);

  // Aplikace otevřená ve dvou záložkách: změny z jiné záložky převezmeme,
  // jinak by jedna záložka při dalším uložení přepsala knihy přidané v druhé.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === BOOKS_STORAGE_KEY) {
        // Jiná záložka uložila svůj seznam → sloučit s naším (nic se neztratí).
        const stored = loadList<Book>(BOOKS_STORAGE_KEY);
        const merged = mergeBooks(stored, booksRef.current, loadDeleted());
        booksRef.current = merged;
        if (merged !== stored) writeBooks(merged);
        setBooks(merged);
      }
      if (e.key === HISTORY_STORAGE_KEY) setScanHistory(loadList<ScanRecord>(HISTORY_STORAGE_KEY));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(scanHistory));
    } catch (e) {
      console.error('Failed to save scan history to localStorage:', e);
    }
  }, [scanHistory]);

  const recordScan = (
    isbn: string,
    status: 'added' | 'duplicate' | 'error',
    book?: Book
  ) => {
    const newRecord: ScanRecord = {
      id: `${isbn || 'bez-isbn'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      isbn,
      scannedAt: new Date().toISOString(),
      status,
      bookTitle: book?.title,
      bookId: book?.id,
      bookCoverUrl: book?.coverUrl,
    };

    setScanHistory((prev) => [newRecord, ...prev].slice(0, 50)); // Keep last 50 scan records
  };

  const addBook = (newBook: Book): { success: boolean; isDuplicate: boolean; book: Book } => {
    const cleanNewIsbn = normalizeIsbn(newBook.isbn);
    // Kniha bez ISBN: duplikát podle ISBN poznat nejde (může jít i o další výtisk).
    // ISBN-10 a ISBN-13 téže knihy se berou jako stejné číslo.
    // Kontrola proti aktuálně uloženým knihám (i z jiné záložky).
    const current = latestBooks();
    const sameIsbn = (b: Book) => cleanNewIsbn !== '' && b.isbn !== '' && isbnKey(b.isbn) === isbnKey(cleanNewIsbn);
    const existingBook = current.find(sameIsbn);

    if (existingBook) {
      recordScan(cleanNewIsbn, 'duplicate', existingBook);
      return { success: false, isDuplicate: true, book: existingBook };
    }

    // Pojistka: mezitím ji mohla přidat jiná záložka.
    updateBooks((prev) => (prev.some((b) => b.id === newBook.id || sameIsbn(b)) ? prev : [newBook, ...prev]));
    recordScan(cleanNewIsbn, 'added', newBook);
    return { success: true, isDuplicate: false, book: newBook };
  };

  /**
   * Vloží knihu bez kontroly duplikátu (volající ji už udělal). Používá
   * funkční aktualizaci, takže je bezpečná i při víc souběžných vyhledáváních.
   */
  const insertBook = (newBook: Book) => {
    const key = newBook.isbn ? isbnKey(newBook.isbn) : '';
    updateBooks((prev) =>
      prev.some((b) => b.id === newBook.id || (key !== '' && b.isbn !== '' && isbnKey(b.isbn) === key)) ? prev : [newBook, ...prev]
    );
  };

  /** Změní počet výtisků o `delta` (nejméně 1). Bezpečné při souběžných změnách. */
  const adjustCopies = (id: string, delta: number) => {
    updateBooks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, copies: Math.max(1, (b.copies && b.copies > 0 ? b.copies : 1) + delta) } : b))
    );
  };

  const updateBook = (updatedBook: Book) => {
    updateBooks((prev) =>
      prev.map((b) => (b.id === updatedBook.id ? updatedBook : b))
    );
  };

  const deleteBook = (id: string) => {
    const deleted = loadDeleted();
    deleted.add(id);
    saveDeleted(deleted);
    updateBooks((prev) => prev.filter((b) => b.id !== id));
  };

  /** Vrátí smazanou knihu zpět (tlačítko „Vrátit“ po smazání). */
  const restoreBook = (book: Book) => {
    const deleted = loadDeleted();
    if (deleted.delete(book.id)) saveDeleted(deleted);
    updateBooks((prev) => (prev.some((b) => b.id === book.id) ? prev : [book, ...prev]));
  };

  /** Přesune knihu do regálu (undefined = bez regálu). */
  const setBookShelf = (id: string, shelfId: string | undefined) => {
    updateBooks((prev) => prev.map((b) => (b.id === id ? { ...b, shelfId } : b)));
  };

  /** Přesune víc knih najednou do regálu (undefined = bez regálu). */
  const moveBooksToShelf = (ids: string[], shelfId: string | undefined) => {
    const set = new Set(ids);
    updateBooks((prev) => prev.map((b) => (set.has(b.id) ? { ...b, shelfId } : b)));
  };

  /** Regál byl smazán – jeho knihy zůstanou v knihovně, jen bez regálu. */
  const removeShelfFromBooks = (shelfId: string) => {
    updateBooks((prev) => prev.map((b) => (b.shelfId === shelfId ? { ...b, shelfId: undefined } : b)));
  };

  const clearAllBooks = () => {
    if (window.confirm('Opravdu chcete smazat celý seznam knih? Tato akce je nevratná.')) {
      const deleted = loadDeleted();
      for (const b of latestBooks()) deleted.add(b.id);
      saveDeleted(deleted);
      updateBooks(() => []);
    }
  };

  const clearScanHistory = () => {
    setScanHistory([]);
  };

  const hasBookWithIsbn = (isbn: string): boolean => {
    const key = isbnKey(isbn);
    return key !== '' && books.some((b) => b.isbn !== '' && isbnKey(b.isbn) === key);
  };

  return {
    books,
    saveFailed,
    scanHistory,
    addBook,
    updateBook,
    deleteBook,
    restoreBook,
    insertBook,
    adjustCopies,
    setBookShelf,
    moveBooksToShelf,
    removeShelfFromBooks,
    clearAllBooks,
    recordScan,
    clearScanHistory,
    hasBookWithIsbn,
  };
}
