import { useEffect, useRef } from 'react';

/*
 * Tlačítko / gesto „Zpět“ na telefonu má zavřít otevřené okno, ne opustit aplikaci.
 *
 * Každé otevřené okno má v historii prohlížeče jeden krok. Když uživatel
 * zmáčkne Zpět, prohlížeč ten krok odebere a my zavřeme poslední otevřené okno.
 * Když se okno zavře jinak (křížkem, tlačítkem), krok z historie odebereme sami.
 *
 * Pozor na souběh: když se jedno okno zavře a hned se otevře jiné (focení
 * obálky → výsledky AI), nesmí se krok nejdřív odebrat a pak přidat – prohlížeč
 * by „zpět“ provedl až po přidání a smazal by krok nového okna. Proto se
 * odebrání odloží a nové okno krok zavřeného okna rovnou převezme.
 */

type Entry = { close: () => void; closedByBack: boolean };

const stack: Entry[] = [];
// Kolik kroků v historii patří zavřeným oknům a ještě se neodebralo.
let pendingRemovals = 0;
// Kolik našich vlastních návratů (history.go) nemáme brát jako stisk Zpět.
let ignorePops = 0;
let listening = false;

function onPopState() {
  if (ignorePops > 0) {
    ignorePops--;
    return;
  }
  const top = stack.pop();
  if (top) {
    top.closedByBack = true;
    top.close();
  }
}

/** Odebere z historie kroky zavřených oken (jedním skokem zpět). */
function flushRemovals() {
  if (pendingRemovals === 0) return;
  const n = pendingRemovals;
  pendingRemovals = 0;
  ignorePops++;
  window.history.go(-n);
}

/**
 * Dokud je `open` true, tlačítko Zpět zavolá `onClose` (místo opuštění aplikace).
 */
export function useBackClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    if (!listening) {
      window.addEventListener('popstate', onPopState);
      listening = true;
    }
    const entry: Entry = { close: () => onCloseRef.current(), closedByBack: false };
    stack.push(entry);
    if (pendingRemovals > 0) {
      // Převezmeme krok právě zavřeného okna – nic se nepřidává ani neodebírá.
      pendingRemovals--;
      window.history.replaceState({ knihovnikOkno: stack.length }, '');
    } else {
      window.history.pushState({ knihovnikOkno: stack.length }, '');
    }
    return () => {
      const index = stack.indexOf(entry);
      if (index >= 0) stack.splice(index, 1);
      if (!entry.closedByBack) {
        // Zavřeno křížkem/tlačítkem → krok odebereme, ale až po tomto vykreslení
        // (mezitím ho může převzít nově otevřené okno).
        pendingRemovals++;
        setTimeout(flushRemovals, 0);
      }
    };
  }, [open]);
}
