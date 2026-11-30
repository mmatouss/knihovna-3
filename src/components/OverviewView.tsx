import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookCopy,
  Camera,
  ChevronRight,
  Hash,
  Keyboard,
  Library,
  LibraryBig,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { Book, Shelf } from '../types/book';
import { BookCover } from './BookCover';
import { getCopies, languageName, normalizeAuthor } from '../utils/bookMatching';

interface OverviewViewProps {
  books: Book[];
  shelves: Shelf[];
  onOpenBook: (book: Book) => void;
  /** Knihovna s knihami z regálu ('all' = vše, 'none' = bez regálu). */
  onOpenShelf: (key: string) => void;
  /** Knihovna jen s knihami, kterým chybí údaje. */
  onOpenMissing: () => void;
  onGoTo: (tab: 'camera' | 'manual' | 'shelves' | 'list') => void;
}

const UNKNOWN_AUTHOR = 'Neznámý autor';
const DAYS = 14;

function plural(n: number, one: string, few: string, many: string) {
  return `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;
}
const booksWord = (n: number) => plural(n, 'kniha', 'knihy', 'knih');

/** Klíč dne v místním čase (aby se „dnes“ nelišilo podle časového pásma). */
function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

const card =
  'bg-white/90 dark:bg-slate-800/90 rounded-2xl border border-slate-200/80 dark:border-slate-700 shadow-[0_1px_2px_rgba(60,40,20,0.05)]';

/** Dlaždice s jedním číslem. */
const StatTile: React.FC<{ label: string; value: number; hint?: string; icon: React.ElementType }> = ({
  label,
  value,
  hint,
  icon: Icon,
}) => (
  <div className={`${card} p-4`}>
    <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {label}
    </p>
    <p className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-slate-900 dark:text-white tabular-nums leading-none">
      {value.toLocaleString('cs-CZ')}
    </p>
    {hint && <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>}
  </div>
);

/**
 * Přehled knihovny: čísla, přírůstky za poslední 2 týdny, knihy podle regálů,
 * co potřebuje pozornost, nejčastější autoři a jazyky, naposledy přidané knihy.
 * Všechno se počítá z knih uložených v tomto zařízení.
 */
export const OverviewView: React.FC<OverviewViewProps> = ({ books, shelves, onOpenBook, onOpenShelf, onOpenMissing, onGoTo }) => {
  // Dnešní datum stačí zjistit jednou.
  const [today] = useState(() => new Date());
  // Sloupec grafu, u kterého se ukazuje bublina (najetí myší / klepnutí).
  const [activeDay, setActiveDay] = useState<number | null>(null);

  const stats = useMemo(() => {
    const copies = books.reduce((sum, b) => sum + getCopies(b), 0);
    const knownShelves = new Set(shelves.map((s) => s.id));
    const shelfCounts = new Map<string, number>();
    let unshelved = 0;
    for (const b of books) {
      if (b.shelfId && knownShelves.has(b.shelfId)) shelfCounts.set(b.shelfId, (shelfCounts.get(b.shelfId) ?? 0) + 1);
      else unshelved++;
    }

    // Přírůstky za posledních 14 dní (včetně dneška).
    const days: Array<{ date: Date; count: number }> = [];
    const index = new Map<string, number>();
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      index.set(dayKey(d), days.length);
      days.push({ date: d, count: 0 });
    }
    for (const b of books) {
      const d = new Date(b.addedAt);
      if (isNaN(d.getTime())) continue;
      const i = index.get(dayKey(d));
      if (i !== undefined) days[i].count++;
    }
    const lastWeek = days.slice(-7).reduce((s, d) => s + d.count, 0);
    const weekBefore = days.slice(0, 7).reduce((s, d) => s + d.count, 0);

    // Nejčastější autoři a jazyky.
    const authorCounts = new Map<string, { name: string; count: number }>();
    for (const b of books) {
      for (const a of new Set(b.authors.filter((x) => x && x !== UNKNOWN_AUTHOR))) {
        const key = normalizeAuthor(a);
        const entry = authorCounts.get(key) ?? { name: a, count: 0 };
        entry.count++;
        authorCounts.set(key, entry);
      }
    }
    const topAuthors = [...authorCounts.values()].sort((x, y) => y.count - x.count || x.name.localeCompare(y.name, 'cs')).slice(0, 5);
    const langCounts = new Map<string, number>();
    for (const b of books) {
      const name = languageName(b.language) || 'neuvedeno';
      langCounts.set(name, (langCounts.get(name) ?? 0) + 1);
    }
    const languages = [...langCounts.entries()].sort((x, y) => y[1] - x[1]);

    return {
      copies,
      shelfCounts,
      unshelved,
      days,
      lastWeek,
      weekBefore,
      missing: books.filter((b) => b.metadataMissing).length,
      withoutIsbn: books.filter((b) => !b.isbn).length,
      withoutDescription: books.filter((b) => !b.metadataMissing && !b.description).length,
      topAuthors,
      languages,
      recent: [...books].sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? '')).slice(0, 8),
    };
  }, [books, shelves, today]);

  if (books.length === 0) {
    return (
      <div className="w-full mx-auto space-y-4">
        <div className={`${card} p-6 text-center space-y-3`}>
          <Library className="w-10 h-10 mx-auto text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Přehled knihovny</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Zatím tu nejsou žádné knihy. Až nějaké naskenujete, uvidíte tu přehled: kolik knih máte, co přibylo, jak jsou
            rozdělené do regálů a co je potřeba doplnit.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button type="button" onClick={() => onGoTo('camera')} className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-1.5">
              <Camera className="w-4 h-4" /> Skenovat knihy
            </button>
            <button type="button" onClick={() => onGoTo('manual')} className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold flex items-center gap-1.5">
              <Keyboard className="w-4 h-4" /> Zapsat ručně
            </button>
          </div>
        </div>
      </div>
    );
  }

  const maxDay = Math.max(1, ...stats.days.map((d) => d.count));
  const shelfRows = [
    ...shelves.map((s) => ({ key: s.id, name: s.name, color: s.color, count: stats.shelfCounts.get(s.id) ?? 0 })),
    ...(stats.unshelved > 0 ? [{ key: 'none', name: 'Bez regálu', color: '', count: stats.unshelved }] : []),
  ];
  const maxShelf = Math.max(1, ...shelfRows.map((r) => r.count));
  const trend = stats.lastWeek - stats.weekBefore;
  const dateLabel = (d: Date) => d.toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' });

  const attention = [
    stats.missing > 0 && {
      key: 'missing',
      text: `${booksWord(stats.missing)} bez údajů`,
      hint: 'Databáze je nenašly – doplňte název a autora.',
      onClick: onOpenMissing,
    },
    shelves.length > 0 && stats.unshelved > 0 && {
      key: 'unshelved',
      text: `${booksWord(stats.unshelved)} bez regálu`,
      hint: 'Zařaďte je do regálu.',
      onClick: () => onOpenShelf('none'),
    },
    stats.withoutDescription > 0 && {
      key: 'description',
      text: `${booksWord(stats.withoutDescription)} bez popisu`,
      hint: 'V detailu knihy zkuste „Doplnit z internetu“.',
      onClick: () => onGoTo('list'),
    },
  ].filter(Boolean) as Array<{ key: string; text: string; hint: string; onClick: () => void }>;

  return (
    <div className="w-full mx-auto space-y-4">
      {/* Nadpis + rychlé akce */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-white leading-tight">Přehled</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Stav knihovny k {today.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => onGoTo('camera')} className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5">
            <Camera className="w-4 h-4" /> Skenovat
          </button>
          <button type="button" onClick={() => onGoTo('list')} className="px-3.5 py-2.5 rounded-xl bg-white/90 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5">
            <Library className="w-4 h-4" /> Knihovna
          </button>
        </div>
      </div>

      {/* Čísla */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Titulů" value={books.length} icon={Library} hint={stats.withoutIsbn > 0 ? `z toho ${stats.withoutIsbn} bez ISBN` : 'všechny s ISBN'} />
        <StatTile label="Výtisků" value={stats.copies} icon={BookCopy} hint={stats.copies > books.length ? `${stats.copies - books.length} navíc (další výtisky)` : 'každý titul 1×'} />
        <StatTile label="Regálů" value={shelves.length} icon={LibraryBig} hint={shelves.length ? `${books.length - stats.unshelved} knih zařazeno` : 'zatím žádné'} />
        <StatTile
          label="Přidáno za 7 dní"
          value={stats.lastWeek}
          icon={TrendingUp}
          hint={trend === 0 ? 'stejně jako týden předtím' : `${trend > 0 ? '+' : '−'}${Math.abs(trend)} oproti týdnu předtím`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Graf: přidané knihy za 14 dní */}
        <section className={`${card} p-4 lg:col-span-2`} aria-labelledby="chart-added">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="chart-added" className="text-sm font-semibold text-slate-900 dark:text-white">
              Přidané knihy za posledních 14 dní
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">celkem {stats.days.reduce((s, d) => s + d.count, 0)}</span>
          </div>
          <div className="relative mt-4">
            {/* Bublina s hodnotou */}
            {activeDay !== null && (
              <div
                className="absolute -top-2 z-10 -translate-x-1/2 -translate-y-full px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium whitespace-nowrap shadow-lg pointer-events-none"
                style={{ left: `${((activeDay + 0.5) / DAYS) * 100}%` }}
                role="status"
              >
                {dateLabel(stats.days[activeDay].date)}: <strong>{booksWord(stats.days[activeDay].count)}</strong>
              </div>
            )}
            {/* Mřížka – jen nejvyšší hodnota a nula, nevýrazně */}
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-slate-200 dark:border-slate-700" aria-hidden="true" />
            <span className="absolute -top-1.5 left-0 -translate-y-full text-[10px] text-slate-400 tabular-nums" aria-hidden="true">
              max {maxDay}
            </span>
            <div className="h-32 flex items-end gap-[2px] border-b border-slate-300 dark:border-slate-600" onPointerLeave={(e) => e.pointerType === 'mouse' && setActiveDay(null)}>
              {stats.days.map((d, i) => (
                <button
                  key={i}
                  type="button"
                  className="group relative flex-1 h-full flex items-end focus:outline-none"
                  // Najetí jen myší – telefon po klepnutí posílá i „odjetí“, které by bublinu hned zavřelo.
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setActiveDay(i)}
                  onFocus={() => setActiveDay(i)}
                  onBlur={() => setActiveDay(null)}
                  // Telefon při klepnutí pošle „najetí“ i „klik“ – klik proto bublinu jen ukáže (nepřepíná).
                  onClick={() => setActiveDay(i)}
                  aria-label={`${dateLabel(d.date)}: ${booksWord(d.count)}`}
                >
                  <span
                    className={`w-full rounded-t-[4px] transition-colors ${
                      d.count === 0
                        ? 'h-[2px] bg-slate-200 dark:bg-slate-700'
                        : activeDay === i
                        ? 'bg-indigo-700 dark:bg-indigo-300'
                        : 'bg-indigo-600 dark:bg-indigo-400 group-hover:bg-indigo-700 dark:group-hover:bg-indigo-300'
                    }`}
                    style={d.count ? { height: `${(d.count / maxDay) * 100}%`, minHeight: 4 } : undefined}
                  />
                </button>
              ))}
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] text-slate-500 dark:text-slate-400" aria-hidden="true">
              <span>{stats.days[0].date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' })}</span>
              <span>{stats.days[7].date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' })}</span>
              <span>dnes</span>
            </div>
          </div>
          {/* Tabulková podoba pro čtečky obrazovky */}
          <table className="sr-only">
            <caption>Přidané knihy po dnech</caption>
            <tbody>
              {stats.days.map((d, i) => (
                <tr key={i}>
                  <th scope="row">{dateLabel(d.date)}</th>
                  <td>{d.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Potřebuje pozornost */}
        <section className={`${card} p-4`} aria-labelledby="attention">
          <h3 id="attention" className="text-sm font-semibold text-slate-900 dark:text-white">
            Potřebuje pozornost
          </h3>
          {attention.length === 0 ? (
            <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
              <Sparkles className="w-4 h-4" /> Všechno je v pořádku.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-700/60">
              {attention.map((a) => (
                <li key={a.key}>
                  <button type="button" onClick={a.onClick} className="w-full py-2.5 flex items-center gap-3 text-left group">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-slate-900 dark:text-white">{a.text}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">{a.hint}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-indigo-500" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Knihy podle regálů */}
        <section className={`${card} p-4 lg:col-span-2`} aria-labelledby="by-shelf">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="by-shelf" className="text-sm font-semibold text-slate-900 dark:text-white">
              Knihy podle regálů
            </h3>
            <button type="button" onClick={() => onGoTo('shelves')} className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 py-1">
              {shelves.length ? 'Regály' : 'Vytvořit regály'}
            </button>
          </div>
          {shelves.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Knihy zatím nejsou rozdělené do regálů. V záložce Regály si je můžete rozdělit podle kategorií nebo polic.
            </p>
          ) : (
            <ul className="mt-3 space-y-1">
              {shelfRows.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    onClick={() => onOpenShelf(r.key)}
                    className="w-full grid grid-cols-[minmax(0,7.5rem)_1fr_auto] sm:grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 py-1.5 px-1 -mx-1 rounded-lg text-left hover:bg-slate-50 dark:hover:bg-slate-700/50"
                    aria-label={`${r.name}: ${booksWord(r.count)}`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 text-xs text-slate-700 dark:text-slate-200">
                      <span
                        className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${r.color ? '' : 'bg-slate-400 dark:bg-slate-500'}`}
                        style={r.color ? { backgroundColor: r.color } : undefined}
                        aria-hidden="true"
                      />
                      <span className="truncate">{r.name}</span>
                    </span>
                    <span className="h-3 rounded-r-[4px] bg-slate-100 dark:bg-slate-700/60 overflow-hidden" aria-hidden="true">
                      <span
                        className={`block h-full rounded-r-[4px] ${r.color ? '' : 'bg-slate-400 dark:bg-slate-500'}`}
                        style={{ width: `${(r.count / maxShelf) * 100}%`, ...(r.color ? { backgroundColor: r.color } : {}) }}
                      />
                    </span>
                    <span className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums w-6 text-right">{r.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Autoři a jazyky */}
        <section className={`${card} p-4`} aria-labelledby="authors">
          <h3 id="authors" className="text-sm font-semibold text-slate-900 dark:text-white">
            Nejčastější autoři
          </h3>
          {stats.topAuthors.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">U knih zatím nejsou autoři.</p>
          ) : (
            <ol className="mt-2 space-y-1.5">
              {stats.topAuthors.map((a, i) => (
                <li key={a.name} className="flex items-center gap-2 text-sm">
                  <span className="w-5 text-[11px] text-slate-400 tabular-nums">{i + 1}.</span>
                  <span className="flex-1 min-w-0 truncate text-slate-800 dark:text-slate-100">{a.name}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{a.count}</span>
                </li>
              ))}
            </ol>
          )}
          <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">Jazyky</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {stats.languages.map(([name, count]) => (
              <span key={name} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/70 text-[11px] text-slate-700 dark:text-slate-200">
                {name} <strong className="tabular-nums">{count}</strong>
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* Naposledy přidané */}
      <section className={`${card} p-4`} aria-labelledby="recent">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="recent" className="text-sm font-semibold text-slate-900 dark:text-white">
            Naposledy přidané
          </h3>
          <button type="button" onClick={() => onGoTo('list')} className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 py-1">
            Všechny knihy
          </button>
        </div>
        <div className="mt-3 flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:thin]">
          {stats.recent.map((b) => (
            <button key={b.id} type="button" onClick={() => onOpenBook(b)} className="flex-shrink-0 w-20 sm:w-24 text-left group">
              <BookCover
                title={b.title}
                authors={b.authors}
                coverUrl={b.coverUrl}
                isbn={b.isbn}
                className="w-full aspect-[2/3] transition-transform group-hover:-translate-y-0.5"
              />
              <span className="mt-1.5 block text-[11px] font-medium text-slate-800 dark:text-slate-100 leading-tight line-clamp-2">
                {b.title}
              </span>
              {!b.isbn && (
                <span className="mt-0.5 flex items-center gap-0.5 text-[10px] text-slate-400">
                  <Hash className="w-2.5 h-2.5" /> bez ISBN
                </span>
              )}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
