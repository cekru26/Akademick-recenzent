import type { ReviewProjectState } from '../types/review';

const DB_NAME = 'akademicky_recenzent_db';
const DB_VERSION = 1;
const STORE_NAME = 'project_state';
const PROJECT_KEY = 'current_project';

export const DEFAULT_ASSIGNMENT_BRIEF = `Zadání seminární práce (magisterské studium psychologie):
Vybrat si známou osobnost z historie, která trpěla duševní chorobou (Rudolf II. Habsburský). Popsat projevy tohoto onemocnění u daného jedince, případně absolvovanou léčbu/péči. Sepsat úvahu, jak by probíhala taková léčba v dnešní době – od vyhledání pomoci po obecný návrh terapie. Celkový rozsah seminární práce je 5–10 normostran. Důraz je kladen zejména na syntézu získaných informací z literatury, výukových jednotek a vlastní úvahu.

Požadavky na recenzi:
1. Ověřit dostupnost a úplnost zdrojů; upozornit na nečitelné či chybějící podklady.
2. Kontrola větu po větě: doslovné ověření v citovaném zdroji s uvedením strany/snímku a autentického úryvku; kontrola zkreslení, zjednodušení, záměny korelace za kauzalitu, interpretace metaanalýz a přiměřenosti aplikace na Rudolfa II.
3. Kontrola odborné a klinické správnosti: vyhledání pomoci a stigma, terapeutická aliance s nedůvěřivým pacientem, suicidální riziko a nedobrovolná hospitalizace dle zákona č. 372/2011 Sb., psychiatrické a psychologické vyšetření, MKN-11, diferenciální diagnostika (deprese, bipolární porucha I./II., organické obtíže), neurosyfilis, biopsychosociální model, farmakoterapie deprese a bipolární poruchy, léčba nespavosti, interpretace metaanalýz, KBT a behaviorální aktivace, práce s podezíravostí, dlouhodobá péče a prevence relapsu.
4. Rozlišení historicky doložených skutečností, interpretací historiků, současných odborných poznatků, retrospektivních hypotéz a vlastní psychologické úvahy autorky (včetně posouzení, zda autorka nepřekračuje historické důkazy).
5. Kontrola citací v textu a seznamu literatury podle normy APA 7 (shoda autorů, let, názvů, časopisů, stran a DOI se zdroji).`;

export function createEmptyProjectState(): ReviewProjectState {
  return {
    assignmentBrief: DEFAULT_ASSIGNMENT_BRIEF,
    manuscriptName: '',
    manuscriptPages: [],
    segments: [],
    referenceListText: '',
    sources: [],
    segmentResults: {},
    clinicalAudit: null,
    historicalAudit: null,
    apaAudit: null,
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveProjectState(state: ReviewProjectState): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(state, PROJECT_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('IndexedDB save failed:', err);
  }
}

export async function loadProjectState(): Promise<ReviewProjectState | null> {
  try {
    const db = await openDb();
    return await new Promise<ReviewProjectState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PROJECT_KEY);
      req.onsuccess = () => resolve((req.result as ReviewProjectState) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('IndexedDB load failed:', err);
    return null;
  }
}

export async function clearProjectState(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(PROJECT_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('IndexedDB clear failed:', err);
  }
}
