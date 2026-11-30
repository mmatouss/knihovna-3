import { useState, useCallback, useEffect, useRef } from 'react';
import type { BatchItem, Book, ScanMode, Shelf } from './types/book';
import { useBookStorage } from './hooks/useBookStorage';
import { useShelves } from './hooks/useShelves';
import { useBackClose } from './hooks/useBackClose';
import { ShelfManager } from './components/ShelfManager';
import { ShelfSelect } from './components/ShelfSelect';
import { ShelvesView } from './components/ShelvesView';
import { OverviewView } from './components/OverviewView';
import { enrichBook, fetchBookByIsbn, lookupBookByIsbn } from './services/bookApi';
import { BarcodeScanner } from './components/BarcodeScanner';
import { ManualIsbnInput } from './components/ManualIsbnInput';
import { BookList } from './components/BookList';
import { BookDetailModal } from './components/BookDetailModal';
import { RecentScansList } from './components/RecentScansList';
import { ManualBookForm } from './components/ManualBookForm';
import { CoverPhotoSearch } from './components/CoverPhotoSearch';
import { AiCoverSheet } from './components/AiCoverSheet';
import type { BookCandidate } from './services/coverSearch';
import { BatchLiveBar, BatchSessionPanel } from './components/BatchSessionPanel';
import { playFeedback, unlockAudio } from './utils/feedback';
import { looksLikeBookCode, normalizeIsbn } from './utils/isbn';
import { copiesLabel, findBookByIsbn, findOtherEditions, getCopies } from './utils/bookMatching';
import { Camera, Keyboard, Library, CheckCircle2, AlertCircle, LibraryBig, LayoutDashboard } from 'lucide-react';

export function App() {
  const [activeTab, setActiveTab] = useState<ScanMode>('camera');
  const {
    books,
    saveFailed,
    scanHistory,
    addBook,
    updateBook,
    deleteBook,
    restoreBook,
    recordScan,
    clearAllBooks,
    clearScanHistory,
    insertBook,
    adjustCopies,
    setBookShelf,
    moveBooksToShelf,
    removeShelfFromBooks,
  } = useBookStorage();

  // ---------------------------------------------------------------------
  // Regály: kam se řadí knihy (kategorie / police).
  // ---------------------------------------------------------------------
  const { shelves, addShelf, updateShelf, deleteShelf } = useShelves();
  const [showShelfManager, setShowShelfManager] = useState(false);
  // Regál vybraný v knihovně ('all' = vše) – nastaví ho i klepnutí na regál v záložce Regály.
  const [libraryShelf, setLibraryShelf] = useState('all');
  // Otevření Knihovny s přednastaveným filtrem (z Přehledu); `n` vynutí nové otevření seznamu.
  const [libraryPreset, setLibraryPreset] = useState<{ missingOnly: boolean; n: number }>({ missingOnly: false, n: 0 });
  // Výběr knih pro regál (tlačítko „+ Přidat knihy“ v záložce Regály).
  const [pickForShelfId, setPickForShelfId] = useState<string | null>(null);
  /** Přepnutí záložky (zruší rozpracovaný výběr knih pro regál). */
  const switchTab = (tab: ScanMode) => {
    setPickForShelfId(null);
    // Přednastavený filtr z Přehledu platí jen pro jedno otevření Knihovny.
    setLibraryPreset((prev) => (prev.missingOnly ? { ...prev, missingOnly: false } : prev));
    setActiveTab(tab);
  };
  // Tlačítko Zpět na telefonu: z jiné záložky vrátí na skener (neopustí aplikaci).
  useBackClose(activeTab !== 'camera', () => switchTab('camera'));
  useBackClose(showShelfManager, () => setShowShelfManager(false));
  const pickForShelf = shelves.find((s) => s.id === pickForShelfId) ?? null;

  /** Hromadné přesunutí knih do regálu (s možností vrátit). */
  const handleMoveBooks = (ids: string[], shelfId: string | undefined, created?: Shelf) => {
    const previous = new Map(books.filter((b) => ids.includes(b.id)).map((b) => [b.id, b.shelfId]));
    moveBooksToShelf(ids, shelfId);
    const shelf = created ?? shelves.find((s) => s.id === shelfId);
    const n = ids.length;
    const what = `${n} ${n === 1 ? 'kniha' : n >= 2 && n <= 4 ? 'knihy' : 'knih'}`;
    showToast('success', shelf ? `${what} → regál „${shelf.name}“.` : `${what} → bez regálu.`, {
      label: 'Vrátit',
      onClick: () => {
        for (const [id, prev] of previous) setBookShelf(id, prev);
        setNotification(null);
      },
    });
  };
  // Regál, do kterého se ukládají nově naskenované/zapsané knihy ('' = nezařazovat).
  // Hodí se při katalogizaci police po polici. Pamatuje se v tomto zařízení.
  const [scanShelfIdRaw, setScanShelfId] = useState(() => {
    try {
      return localStorage.getItem('knihovnik_scan_shelf') ?? '';
    } catch {
      return '';
    }
  });
  // Smazaný regál se už nepoužije.
  const scanShelfId = shelves.some((s) => s.id === scanShelfIdRaw) ? scanShelfIdRaw : '';
  useEffect(() => {
    try {
      localStorage.setItem('knihovnik_scan_shelf', scanShelfId);
    } catch {
      /* nevadí */
    }
  }, [scanShelfId]);
  /** Nová kniha dostane regál vybraný ve skeneru (pokud nějaký je). */
  const withScanShelf = (book: Book): Book => (scanShelfId ? { ...book, shelfId: scanShelfId } : book);
  const scanShelf = shelves.find((s) => s.id === scanShelfId);

  const handleDeleteShelf = (shelfId: string) => {
    deleteShelf(shelfId);
    removeShelfFromBooks(shelfId);
  };

  /** Výběr „Ukládat do regálu“ – stejný ve skeneru i v ručním zadání. */
  const scanShelfRow = (
    <label className="w-full max-w-md mx-auto flex items-center gap-2 px-3 py-0.5 rounded-2xl bg-white/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
      <LibraryBig className="w-4 h-4 flex-shrink-0 text-indigo-600 dark:text-indigo-400" />
      <span className="whitespace-nowrap">Ukládat do regálu:</span>
      {scanShelf && (
        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: scanShelf.color }} aria-hidden="true" />
      )}
      <ShelfSelect
        shelves={shelves}
        value={scanShelfId}
        onChange={setScanShelfId}
        onCreate={addShelf}
        emptyLabel="Nezařazovat"
        aria-label="Regál pro nově přidané knihy"
        className="flex-1 min-w-0 bg-transparent py-2 font-semibold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
      />
    </label>
  );
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  // Jak otevřít detail: rovnou v úpravách (údaje se nenašly) / s nabídkou dalšího výtisku.
  const [modalMode, setModalMode] = useState<{ edit: boolean; duplicate: boolean }>({ edit: false, duplicate: false });
  // Předvyplnění ručního zadání (např. částečně přečtené číslo ze skeneru).
  const [manualPrefill, setManualPrefill] = useState<{ value?: string; note?: string; n: number }>({ n: 0 });

  const openBook = (book: Book, mode: { edit?: boolean; duplicate?: boolean } = {}) => {
    setModalMode({ edit: Boolean(mode.edit), duplicate: Boolean(mode.duplicate) });
    setSelectedBook(book);
  };

  // Ruční zápis knihy bez ISBN.
  const handleManualBookAdd = (book: Book) => {
    addBook(withScanShelf(book));
    showToast('success', `Kniha bez ISBN uložena: "${book.title}"`);
  };

  // Kniha bez ISBN nalezená podle fotky obálky.
  const newBookWithoutIsbn = (fields: Omit<Book, 'id' | 'isbn' | 'addedAt'>): Book => ({
    ...fields,
    id: `bez-isbn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    isbn: '',
    addedAt: new Date().toISOString(),
  });

  // Fotka obálky ze skeneru čekající na rozpoznání AI (null = okno zavřené).
  const [aiPhoto, setAiPhoto] = useState<Blob | null>(null);
  // Zpět zavře okno s výsledky AI / detail knihy.
  useBackClose(aiPhoto !== null, () => setAiPhoto(null));
  useBackClose(selectedBook !== null, () => setSelectedBook(null));

  const handleCoverPick = (candidate: BookCandidate, photoUrl?: string) => {
    const book = newBookWithoutIsbn({
      title: candidate.title,
      authors: candidate.authors.length > 0 ? candidate.authors : ['Neznámý autor'],
      publisher: candidate.publisher ?? '',
      publishedDate: candidate.year ?? '',
      pageCount: candidate.pageCount,
      description: candidate.description ?? '',
      language: candidate.language,
      categories: candidate.categories ?? [],
      // Fotka je obálka právě této knihy – má přednost před obrázkem z databáze.
      coverUrl: photoUrl ?? candidate.coverUrl,
      source: candidate.aiConfidence
        ? candidate.source === 'AI odhad'
          ? 'AI Gemini (podle obálky)'
          : `AI Gemini (podle obálky), ${candidate.source}`
        : `${candidate.source} (podle názvu)`,
    });
    addBook(withScanShelf(book));
    showToast('success', `Kniha bez ISBN uložena: "${book.title}"`, {
      label: 'Zkontrolovat',
      onClick: () => {
        openBook(book, { edit: true });
        setNotification(null);
      },
    });
  };

  // AI/hledání našlo knihu, která už v knihovně je → přidáme další výtisk místo duplikátu.
  const handleAddCopy = (book: Book) => {
    const next = getCopies(book) + 1;
    adjustCopies(book.id, 1);
    recordScan(book.isbn, 'duplicate', book);
    showToast('success', `Přidán výtisk: „${book.title}“ (teď ${copiesLabel(next)}).`, {
      label: 'Zobrazit',
      onClick: () => {
        openBook({ ...book, copies: next });
        setNotification(null);
      },
    });
  };

  const handleCoverManual = (title: string, photoUrl?: string) => {
    const book = newBookWithoutIsbn({
      title: title.trim() || 'Kniha bez názvu',
      authors: ['Neznámý autor'],
      coverUrl: photoUrl,
      shelfId: scanShelfId || undefined,
    });
    addBook(book);
    showToast('warning', 'Doplňte prosím název, autora a další údaje.');
    openBook(book, { edit: true });
  };

  // ---------------------------------------------------------------------
  // Rychlé skenování: kniha za knihou, bez vyskakovacích oken, jen pípnutí.
  // ---------------------------------------------------------------------
  const readPref = (key: string, fallback: string) => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const [batchMode, setBatchMode] = useState(() => readPref('knihovnik_batch_mode', '0') === '1');
  const [duplicateMode, setDuplicateMode] = useState<'copy' | 'skip'>(() =>
    readPref('knihovnik_batch_duplicates', 'copy') === 'skip' ? 'skip' : 'copy'
  );
  const [soundOn, setSoundOn] = useState(() => readPref('knihovnik_batch_sound', '1') === '1');
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);

  // Nastavení si pamatujeme v tomto zařízení.
  useEffect(() => {
    try {
      localStorage.setItem('knihovnik_batch_mode', batchMode ? '1' : '0');
      localStorage.setItem('knihovnik_batch_duplicates', duplicateMode);
      localStorage.setItem('knihovnik_batch_sound', soundOn ? '1' : '0');
    } catch {
      /* úložiště nedostupné – nevadí */
    }
  }, [batchMode, duplicateMode, soundOn]);

  // Prohlížeč povolí zvuk až po první akci uživatele (dotyk, klávesa).
  useEffect(() => {
    if (!batchMode) return;
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [batchMode]);

  // Aktuální seznam knih pro souběžná vyhledávání (stav Reactu se mění až po vykreslení).
  const booksRef = useRef(books);
  useEffect(() => {
    booksRef.current = books;
  }, [books]);
  // Rozběhnutá vyhledávání podle ISBN – stejná kniha naskenovaná dvakrát rychle za sebou
  // se nevyhledává dvakrát, druhý sken počká na první a přidá výtisk.
  const pendingLookupsRef = useRef(new Map<string, Promise<Book | null>>());

  const updateBatchItem = (id: string, patch: Partial<BatchItem>) =>
    setBatchItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const handleBatchScan = async (isbn: string) => {
    const clean = normalizeIsbn(isbn);
    const itemId = `${clean}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setBatchItems((prev) => [{ id: itemId, isbn: clean, status: 'pending', scannedAt: Date.now() }, ...prev]);

    const bookInfo = (book: Book) => ({
      bookId: book.id,
      title: book.metadataMissing ? undefined : book.title,
      authors: book.authors,
      coverUrl: book.coverUrl,
    });

    // Kniha už v knihovně je → další výtisk, nebo přeskočit (podle nastavení).
    // Když je ve skeneru vybraný regál a kniha v něm ještě není, přesuneme ji tam
    // (uspořádání už zkatalogizované knihovny police po polici).
    const handleExisting = (book: Book) => {
      const target = scanShelf;
      if (target && book.shelfId !== target.id) {
        setBookShelf(book.id, target.id);
        booksRef.current = booksRef.current.map((b) => (b.id === book.id ? { ...b, shelfId: target.id } : b));
        recordScan(book.isbn, 'duplicate', book);
        updateBatchItem(itemId, { status: 'moved', ...bookInfo(book), prevShelfId: book.shelfId, shelfName: target.name });
        playFeedback('added', soundOn);
        return;
      }
      if (duplicateMode === 'copy') {
        adjustCopies(book.id, 1);
        recordScan(book.isbn, 'duplicate', book);
        updateBatchItem(itemId, { status: 'copy', ...bookInfo(book) });
        playFeedback('copy', soundOn);
      } else {
        updateBatchItem(itemId, { status: 'skipped', ...bookInfo(book) });
        playFeedback('warning', soundOn);
      }
    };

    // Čárový kód, který není ISBN (např. 859… na časopisu) – nic nehledáme.
    if (!looksLikeBookCode(clean)) {
      updateBatchItem(itemId, { status: 'notIsbn' });
      playFeedback('error', soundOn);
      return;
    }

    const existing = findBookByIsbn(clean, booksRef.current);
    if (existing) {
      handleExisting(existing);
      return;
    }

    const inFlight = pendingLookupsRef.current.get(clean);
    if (inFlight) {
      const book = await inFlight;
      if (book) handleExisting(book);
      else updateBatchItem(itemId, { status: 'error' });
      return;
    }

    const lookup = (async (): Promise<Book | null> => {
      try {
        const fetched = withScanShelf(await fetchBookByIsbn(clean));
        insertBook(fetched);
        booksRef.current = [fetched, ...booksRef.current];
        recordScan(clean, 'added', fetched);
        updateBatchItem(itemId, { status: fetched.metadataMissing ? 'notFound' : 'added', ...bookInfo(fetched) });
        playFeedback(fetched.metadataMissing ? 'warning' : 'added', soundOn);
        return fetched;
      } catch (err) {
        console.error(err);
        updateBatchItem(itemId, { status: 'error' });
        playFeedback('error', soundOn);
        return null;
      } finally {
        pendingLookupsRef.current.delete(clean);
      }
    })();
    pendingLookupsRef.current.set(clean, lookup);
    await lookup;
  };

  // Vrácení jedné akce z relace (smaže novou knihu / ubere výtisk).
  const handleBatchUndo = (itemId: string) => {
    const item = batchItems.find((i) => i.id === itemId);
    if (!item || item.undone || !item.bookId) return;
    if (item.status === 'copy') {
      adjustCopies(item.bookId, -1);
      updateBatchItem(itemId, { undone: true });
    } else if (item.status === 'moved') {
      // Vrátit knihu do regálu, kde stála předtím.
      const bookId = item.bookId;
      setBookShelf(bookId, item.prevShelfId);
      booksRef.current = booksRef.current.map((b) => (b.id === bookId ? { ...b, shelfId: item.prevShelfId } : b));
      updateBatchItem(itemId, { undone: true });
    } else if (item.status === 'added' || item.status === 'notFound') {
      const bookId = item.bookId;
      deleteBook(bookId);
      booksRef.current = booksRef.current.filter((b) => b.id !== bookId);
      // Smazaná kniha → i její další výtisky z této relace jsou pryč.
      setBatchItems((prev) => prev.map((i) => (i.bookId === bookId ? { ...i, undone: true } : i)));
    }
  };

  const goToManualEntry = (value?: string, note?: string) => {
    setManualPrefill((prev) => ({ value, note, n: prev.n + 1 }));
    setActiveTab('manual');
  };
  const [isLoading, setIsLoading] = useState(false);
  const [notification, setNotification] = useState<{
    id: number;
    type: 'success' | 'warning' | 'error';
    message: string;
    action?: { label: string; onClick: () => void };
  } | null>(null);

  const showToast = (
    type: 'success' | 'warning' | 'error',
    message: string,
    action?: { label: string; onClick: () => void }
  ) => {
    // Každá hláška má vlastní číslo – starší časovač tak nezavře novější hlášku se stejným textem.
    const id = Date.now() + Math.random();
    setNotification({ id, type, message, action });
    setTimeout(() => {
      setNotification((prev) => (prev?.id === id ? null : prev));
    }, action ? 7000 : 3500);
  };

  // Doplnění chybějících údajů (počet stran, jazyk…) z online databází.
  const handleEnrichBook = async (book: Book) => {
    try {
      const { book: enriched, filled } = await enrichBook(book);
      if (filled.length > 0) {
        updateBook(enriched);
        setSelectedBook(enriched);
        showToast('success', `Doplněno: ${filled.join(', ')}.`);
      } else {
        showToast('warning', 'V online databázích se žádné další údaje nenašly.');
      }
    } catch (err) {
      console.error(err);
      showToast('error', 'Údaje se nepodařilo načíst. Zkontrolujte připojení k internetu.');
    }
  };

  // Smazání knihy s možností vrátit to zpět.
  const handleDeleteBook = (id: string) => {
    const deleted = books.find((b) => b.id === id);
    deleteBook(id);
    setSelectedBook(null);
    if (deleted) {
      showToast('success', `Kniha „${deleted.title}“ byla smazána.`, {
        label: 'Vrátit zpět',
        onClick: () => {
          restoreBook(deleted);
          setNotification(null);
        },
      });
    }
  };

  const handleIsbnDetected = useCallback(
    async (isbn: string) => {
      if (isLoading) return;

      // Čárový kód, který není ISBN (EAN knihy vždy začíná 978 nebo 979).
      if (!looksLikeBookCode(isbn)) {
        showToast('warning', `Kód ${normalizeIsbn(isbn)} není ISBN knihy. Najděte na knize čárový kód začínající 978 nebo 979, nebo zadejte ISBN ručně.`, {
          label: 'Zadat ručně',
          onClick: () => {
            goToManualEntry();
            setNotification(null);
          },
        });
        return;
      }
      setIsLoading(true);

      try {
        // Duplikát: knihu se stejným ISBN už máme – nabídneme přidání dalšího výtisku
        // (a zbytečně ji nehledáme v online databázích).
        const existing = findBookByIsbn(isbn, books);
        // Ve skeneru je vybraný regál a kniha v něm není → jen ji tam přesuneme.
        if (existing && scanShelf && existing.shelfId !== scanShelf.id) {
          const previous = existing.shelfId;
          setBookShelf(existing.id, scanShelf.id);
          recordScan(existing.isbn, 'duplicate', existing);
          showToast('success', `„${existing.title}“ zařazena do regálu „${scanShelf.name}“.`, {
            label: 'Vrátit',
            onClick: () => {
              setBookShelf(existing.id, previous);
              setNotification(null);
            },
          });
          return;
        }
        if (existing) {
          recordScan(existing.isbn, 'duplicate', existing);
          showToast('warning', `„${existing.title}“ už v knihovně je (${copiesLabel(getCopies(existing))}).`);
          openBook(existing, { duplicate: true });
          return;
        }

        const { book: lookedUp, offline } = await lookupBookByIsbn(isbn);
        // Nová kniha dostane regál vybraný ve skeneru.
        const fetchedBook = scanShelfId ? { ...lookedUp, shelfId: scanShelfId } : lookedUp;
        const result = addBook(fetchedBook);
        const otherEditions = result.isDuplicate ? [] : findOtherEditions(fetchedBook, books);

        if (result.isDuplicate) {
          showToast('warning', `Kniha s ISBN ${isbn} ("${result.book.title}") už v knihovně je.`);
          openBook(result.book, { duplicate: true });
        } else if (fetchedBook.metadataMissing) {
          // Kniha není v žádné databázi – necháme knihovníka doplnit údaje ručně.
          showToast(
            'warning',
            offline
              ? 'Nepodařilo se spojit s databázemi knih (zkontrolujte internet). Údaje doplňte ručně, nebo později tlačítkem „Doplnit z internetu“.'
              : `Kniha s ISBN ${isbn} nebyla v databázích nalezena. Doplňte prosím údaje ručně.`
          );
          openBook(fetchedBook, { edit: true });
        } else if (otherEditions.length > 0) {
          // Stejná kniha, ale jiné vydání (jiné ISBN) – uložíme jako samostatný záznam.
          const years = otherEditions.map((b) => b.publishedDate || '?').join(', ');
          showToast(
            'success',
            `Přidáno: "${fetchedBook.title}" – v knihovně je i jiné vydání (${years}).`,
            { label: 'Zobrazit', onClick: () => { openBook(fetchedBook); setNotification(null); } }
          );
        } else {
          const missing = [
            fetchedBook.authors.every((a) => a === 'Neznámý autor') && 'autor',
            !fetchedBook.pageCount && 'počet stran',
            !fetchedBook.description && 'popis',
          ].filter(Boolean);
          showToast(
            'success',
            missing.length > 0
              ? `Přidáno: "${fetchedBook.title}". Nenašlo se: ${missing.join(', ')} – můžete doplnit ručně.`
              : `Přidáno a uloženo: "${fetchedBook.title}"`,
            missing.length > 0
              ? { label: 'Doplnit', onClick: () => { openBook(fetchedBook, { edit: true }); setNotification(null); } }
              : undefined
          );
        }
      } catch (err) {
        console.error(err);
        showToast('error', 'Nepodařilo se načíst informace o knize. Zkuste to znovu, nebo knihu zapište ručně.');
      } finally {
        setIsLoading(false);
      }
    },
    [addBook, books, recordScan, isLoading, scanShelfId, scanShelf, setBookShelf]
  );

  return (
    <div className="min-h-dvh paper-bg bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 flex flex-col font-sans pb-24 sm:pb-8">
      {/* Top Application Header */}
      <header className="sticky top-0 z-30 bg-slate-50/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800 px-4 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 64 64" className="w-10 h-10 flex-shrink-0 drop-shadow-sm" aria-hidden="true">
              <rect width="64" height="64" rx="14" className="fill-indigo-700 dark:fill-indigo-600" />
              <path d="M16 18c6-2 11-1.5 16 2v28c-5-3.5-10-4-16-2z" fill="#f4ead5" />
              <path d="M48 18c-6-2-11-1.5-16 2v28c5-3.5 10-4 16-2z" fill="#e6d7b5" />
              <path d="M38 14h6v14l-3-2.4-3 2.4z" fill="#b8862b" />
            </svg>
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white leading-none">Knihovník</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Katalog školní knihovny</p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => switchTab('list')}
              className="relative pl-2.5 pr-3 py-1.5 bg-white/80 hover:bg-white dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors flex items-center gap-1.5 shadow-[0_1px_2px_rgba(60,40,20,0.06)]"
            >
              <Library className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>
                {books.length} {books.length === 1 ? 'kniha' : books.length >= 2 && books.length <= 4 ? 'knihy' : 'knih'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:pt-6 space-y-4">
        {/* Knihovnu se nepodařilo uložit (plná paměť prohlížeče) – trvalé varování */}
        {saveFailed && (
          <div role="alert" className="max-w-md mx-auto flex items-start gap-2 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-100">
            <AlertCircle className="w-5 h-5 flex-shrink-0 text-rose-600 dark:text-rose-400" />
            <p>
              <strong>Poslední změny se nepodařilo uložit</strong> – paměť prohlížeče je plná (nejvíc místa zabírají
              fotky obálek). Po zavření aplikace by se ztratily. Stáhněte si zálohu přes <em>Export CSV</em> v Knihovně
              a smažte knihy, které nepotřebujete.
            </p>
          </div>
        )}

        {/* Toast Notification */}
        {notification && (
          <div
            className={`fixed top-16 left-1/2 -translate-x-1/2 z-[45] w-11/12 max-w-md p-3.5 rounded-2xl shadow-lg border flex items-center space-x-3 anim-toast ${
              notification.type === 'success'
                ? 'bg-emerald-900/90 border-emerald-700 text-emerald-100 backdrop-blur-md'
                : notification.type === 'warning'
                ? 'bg-amber-900/90 border-amber-700 text-amber-100 backdrop-blur-md'
                : 'bg-rose-900/90 border-rose-700 text-rose-100 backdrop-blur-md'
            }`}
          >
            {notification.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0" />
            )}
            <p className="text-xs font-medium leading-tight flex-1">{notification.message}</p>
            {notification.action && (
              <button
                type="button"
                onClick={notification.action.onClick}
                className="px-3 py-2 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-bold whitespace-nowrap"
              >
                {notification.action.label}
              </button>
            )}
          </div>
        )}

        {/* Desktop Tab Selector */}
        <div className="hidden sm:flex bg-slate-200/50 dark:bg-slate-800/80 p-1 rounded-full max-w-2xl mx-auto border border-slate-200/70 dark:border-slate-700">
          <button
            onClick={() => switchTab('overview')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold flex items-center justify-center space-x-2 transition-all ${
              activeTab === 'overview'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>Přehled</span>
          </button>
          <button
            onClick={() => switchTab('camera')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold flex items-center justify-center space-x-2 transition-all ${
              activeTab === 'camera'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>Skener kamery</span>
          </button>
          <button
            onClick={() => switchTab('manual')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold flex items-center justify-center space-x-2 transition-all ${
              activeTab === 'manual'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Keyboard className="w-4 h-4" />
            <span>Ruční zadání</span>
          </button>
          <button
            onClick={() => switchTab('shelves')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold flex items-center justify-center space-x-2 transition-all ${
              activeTab === 'shelves'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LibraryBig className="w-4 h-4" />
            <span>Regály</span>
          </button>
          <button
            onClick={() => switchTab('list')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold flex items-center justify-center space-x-2 transition-all ${
              activeTab === 'list'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Library className="w-4 h-4" />
            <span>Knihovna ({books.length})</span>
          </button>
        </div>

        {/* Active Tab View Body */}
        <div className="mt-2 space-y-4">
          {activeTab === 'camera' && (
            <div className="space-y-4">
              {/* Nadpis + přepínač rychlého skenování na jednom řádku */}
              <div className="w-full max-w-md mx-auto flex items-end justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <h2 className="text-2xl font-semibold text-slate-900 dark:text-white leading-tight">Naskenujte knihu</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Čárový kód, číslo ISBN, nebo obálka s AI.
                  </p>
                </div>
                <label
                  className={`flex-shrink-0 flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full border cursor-pointer select-none transition-colors ${
                    batchMode
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-white/90 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                  title="Kniha za knihou bez vyskakovacích oken – jen pípnutí"
                >
                  <span className="text-xs font-semibold">Rychlé</span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="sr-only peer"
                    checked={batchMode}
                    onChange={(e) => {
                      if (e.target.checked) unlockAudio();
                      setBatchMode(e.target.checked);
                    }}
                    aria-label="Rychlé skenování – kniha za knihou bez vyskakovacích oken"
                  />
                  <span className="relative w-9 h-5 rounded-full bg-slate-300 dark:bg-slate-600 peer-checked:bg-white/30 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 transition-colors after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4" />
                </label>
              </div>
              {batchMode && (
                <p className="max-w-md mx-auto -mt-2 text-[11px] text-indigo-700 dark:text-indigo-300">
                  Rychlé skenování: kniha za knihou bez vyskakovacích oken – jen pípnutí.
                </p>
              )}

              {batchMode && <BatchLiveBar items={batchItems} onUndo={handleBatchUndo} />}

              <BarcodeScanner
                onScanSuccess={batchMode ? handleBatchScan : handleIsbnDetected}
                isScanningActive={activeTab === 'camera'}
                isPaused={selectedBook !== null || aiPhoto !== null || (!batchMode && isLoading)}
                repeatDelayMs={batchMode ? 2000 : 5000}
                onManualEntry={goToManualEntry}
                onCoverPhoto={setAiPhoto}
                // Regál pro nové knihy – malá „pilulka“ přímo v obraze kamery (nezabírá místo).
                topLeft={
                  shelves.length > 0 ? (
                    <label className="max-w-full flex items-center gap-1.5 pl-3 pr-1 rounded-full bg-black/55 backdrop-blur-md text-white text-xs">
                      <LibraryBig className="w-3.5 h-3.5 flex-shrink-0 opacity-80" aria-hidden="true" />
                      {scanShelf && (
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0 ring-1 ring-white/60" style={{ backgroundColor: scanShelf.color }} aria-hidden="true" />
                      )}
                      <ShelfSelect
                        shelves={shelves}
                        value={scanShelfId}
                        onChange={setScanShelfId}
                        onCreate={addShelf}
                        emptyLabel="Nezařazovat do regálu"
                        aria-label="Regál pro nově přidané knihy"
                        className="min-w-0 max-w-[11rem] truncate bg-transparent py-2.5 pr-1 font-semibold focus:outline-none cursor-pointer [&>option]:text-slate-900"
                      />
                    </label>
                  ) : undefined
                }
              />

              {batchMode && (
                <BatchSessionPanel
                  items={batchItems}
                  duplicateMode={duplicateMode}
                  onDuplicateModeChange={setDuplicateMode}
                  soundOn={soundOn}
                  onSoundChange={(on) => {
                    if (on) unlockAudio();
                    setSoundOn(on);
                  }}
                  onUndo={handleBatchUndo}
                  onNewSession={() => setBatchItems([])}
                  onOpenBook={(bookId, edit) => {
                    const book = books.find((b) => b.id === bookId);
                    if (book) openBook(book, { edit });
                  }}
                />
              )}


              {!batchMode && isLoading && (
                <div className="flex items-center justify-center space-x-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 p-3 rounded-2xl max-w-md mx-auto border border-indigo-100 dark:border-indigo-900">
                  <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  <span>Vyhledávám informace o knize v databázi...</span>
                </div>
              )}

              {!batchMode && (
                <RecentScansList
                  scanHistory={scanHistory}
                  books={books}
                  onSelectBook={(book) => openBook(book)}
                  onClearHistory={clearScanHistory}
                  onViewAll={() => switchTab('list')}
                />
              )}
            </div>
          )}

          {activeTab === 'manual' && (
            <div className="py-2 space-y-4">
              {shelves.length > 0 && scanShelfRow}

              <ManualIsbnInput
                key={manualPrefill.n}
                onSearch={handleIsbnDetected}
                isLoading={isLoading}
                initialValue={manualPrefill.value}
                initialNote={manualPrefill.note}
              />

              <CoverPhotoSearch
                books={books}
                onPick={handleCoverPick}
                onManual={handleCoverManual}
                onSelectBook={(book) => openBook(book)}
                onAddCopy={handleAddCopy}
              />

              <ManualBookForm
                books={books}
                onAdd={handleManualBookAdd}
                onSelectBook={(book) => openBook(book)}
              />

              <RecentScansList
                scanHistory={scanHistory}
                books={books}
                onSelectBook={(book) => openBook(book)}
                onClearHistory={clearScanHistory}
                onViewAll={() => switchTab('list')}
              />
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewView
              books={books}
              shelves={shelves}
              onOpenBook={(book) => openBook(book)}
              onOpenShelf={(key) => {
                setLibraryShelf(key);
                switchTab('list');
                window.scrollTo(0, 0);
              }}
              onOpenMissing={() => {
                setLibraryShelf('all');
                switchTab('list');
                // Až po switchTab (ten přednastavení maže) – poslední nastavení vyhraje.
                setLibraryPreset((prev) => ({ missingOnly: true, n: prev.n + 1 }));
                window.scrollTo(0, 0);
              }}
              onGoTo={(tab) => {
                switchTab(tab);
                window.scrollTo(0, 0);
              }}
            />
          )}

          {activeTab === 'shelves' && (
            <ShelvesView
              shelves={shelves}
              books={books}
              onManage={() => setShowShelfManager(true)}
              onAdd={addShelf}
              onOpenShelf={(key) => {
                setPickForShelfId(null);
                setLibraryShelf(key);
                setActiveTab('list');
                window.scrollTo(0, 0);
              }}
              onAddBooks={(shelf) => {
                // Knihovna ve výběru: knihovník klepne na knihy, které do regálu patří.
                setPickForShelfId(shelf.id);
                setLibraryShelf('all');
                setActiveTab('list');
                window.scrollTo(0, 0);
              }}
            />
          )}

          {activeTab === 'list' && (
            <BookList
              key={libraryPreset.n}
              presetMissingOnly={libraryPreset.missingOnly}
              books={books}
              shelves={shelves}
              onManageShelves={() => setShowShelfManager(true)}
              shelfFilter={libraryShelf}
              onShelfFilterChange={setLibraryShelf}
              onMoveBooks={handleMoveBooks}
              onCreateShelf={addShelf}
              pickForShelf={pickForShelf}
              onPickDone={() => {
                // Po přidání ukážeme obsah regálu, do kterého se knihy přidávaly.
                if (pickForShelf) setLibraryShelf(pickForShelf.id);
                setPickForShelfId(null);
              }}
              onSelectBook={(book) => openBook(book)}
              onClearAll={clearAllBooks}
              onNavigateToScan={() => setActiveTab('camera')}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-slate-50/90 dark:bg-slate-900/90 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 sm:hidden px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-md mx-auto flex items-center justify-around gap-0.5">
          {([
            ['overview', LayoutDashboard, 'Přehled'],
            ['camera', Camera, 'Skener'],
            ['manual', Keyboard, 'Ručně'],
            ['shelves', LibraryBig, 'Regály'],
            ['list', Library, 'Knihovna'],
          ] as const).map(([tab, Icon, label]) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                onClick={() => switchTab(tab)}
                aria-current={active ? 'page' : undefined}
                aria-label={tab === 'list' ? `Knihovna, ${books.length} knih` : undefined}
                className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 px-0.5 transition-colors ${
                  active ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span
                  className={`relative px-3.5 narrow:px-2.5 py-1 rounded-full transition-colors ${
                    active ? 'bg-indigo-100 dark:bg-indigo-900/60' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {/* Počet knih jako odznak (text by se na úzký displej nevešel) */}
                  {tab === 'list' && books.length > 0 && (
                    <span className="absolute -top-1 right-0 min-w-[1.1rem] px-1 rounded-full bg-indigo-600 text-white text-[9px] font-bold leading-[1.1rem] text-center tabular-nums">
                      {books.length > 999 ? '999+' : books.length}
                    </span>
                  )}
                </span>
                <span className={`text-[11px] whitespace-nowrap ${active ? 'font-semibold' : 'font-medium'}`}>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Výsledky AI po vyfocení obálky ve skeneru */}
      {aiPhoto && (
        <AiCoverSheet
          photo={aiPhoto}
          books={books}
          onClose={() => setAiPhoto(null)}
          onPick={(candidate, photoUrl) => {
            setAiPhoto(null);
            handleCoverPick(candidate, photoUrl);
          }}
          onManual={(title, photoUrl) => {
            setAiPhoto(null);
            handleCoverManual(title, photoUrl);
          }}
          onSelectBook={(book) => {
            setAiPhoto(null);
            openBook(book);
          }}
          onAddCopy={(book) => {
            setAiPhoto(null);
            handleAddCopy(book);
          }}
        />
      )}

      {/* Detail Modal */}
      <BookDetailModal
        key={selectedBook?.id ?? 'none'}
        book={selectedBook}
        books={books}
        onSelectBook={(book) => openBook(book)}
        startEditing={modalMode.edit}
        isDuplicateScan={modalMode.duplicate}
        onEnrich={handleEnrichBook}
        onClose={() => setSelectedBook(null)}
        onUpdate={(updated) => {
          updateBook(updated);
          setSelectedBook(updated);
          showToast('success', 'Změny byly uloženy.');
        }}
        onDelete={handleDeleteBook}
        shelves={shelves}
        onCreateShelf={addShelf}
        onChangeShelf={(book, shelfId, created) => {
          setBookShelf(book.id, shelfId);
          setSelectedBook({ ...book, shelfId });
          // Právě vytvořený regál ještě není v `shelves` (stav se obnoví až po vykreslení).
          const shelf = created ?? shelves.find((x) => x.id === shelfId);
          showToast('success', shelf ? `Přesunuto do regálu „${shelf.name}“.` : 'Kniha je teď bez regálu.');
        }}
      />

      {showShelfManager && (
        <ShelfManager
          shelves={shelves}
          books={books}
          onAdd={addShelf}
          onUpdate={updateShelf}
          onDelete={(shelf) => {
            handleDeleteShelf(shelf.id);
            showToast('success', `Regál „${shelf.name}“ byl smazán.`);
          }}
          onClose={() => setShowShelfManager(false)}
        />
      )}
    </div>
  );
}

export default App;
