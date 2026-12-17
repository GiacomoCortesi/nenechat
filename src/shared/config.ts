/**
 * Configurazione unica di limiti e liste consentite.
 * Il server applica tutti questi valori; il client li usa solo per
 * mostrare errori anticipati e contatori.
 */

export const LIMITS = {
  /** Lunghezza massima di un messaggio (caratteri Unicode). */
  messageMaxLength: 300,
  /** Lunghezza massima di un nickname (caratteri Unicode). */
  nicknameMaxLength: 24,
  /** Intervallo minimo tra due messaggi dello stesso utente. */
  messageIntervalMs: 1500,
  /** Intervallo minimo tra due trilli dello stesso utente. */
  nudgeUserIntervalMs: 30_000,
  /** Intervallo minimo tra due trilli qualsiasi nella stanza. */
  nudgeGlobalIntervalMs: 8_000,
  /** Intervallo minimo tra due foto dello stesso utente. */
  photoUserIntervalMs: 20_000,
  /** Dimensione massima di una foto dopo la compressione. */
  photoMaxBytes: 400 * 1024,
  /** Lato massimo (px) a cui il telefono ridimensiona la foto. */
  photoMaxSide: 1280,
  /** Messaggi inviati all'accesso (e massimo recuperato alla riconnessione). */
  historyOnWelcome: 100,
  /** Messaggi tenuti nel DOM del proiettore. */
  screenDomMax: 100,
  /** Messaggi tenuti nel DOM del telefono. */
  guestDomMax: 150,
  /** Cancellazione automatica dopo l'ultimo messaggio. */
  retentionMs: 48 * 60 * 60 * 1000,
  /** Durata di una foto nel visualizzatore del proiettore. */
  photoViewerMs: 7_000,
  /** Lunghezza massima del nome della festa. */
  partyNameMaxLength: 40,
} as const;

/** Font consentiti (nome mostrato → stack CSS). */
export const FONTS: Record<string, string> = {
  Tahoma: 'Tahoma, Verdana, "DejaVu Sans", sans-serif',
  Verdana: 'Verdana, Tahoma, "DejaVu Sans", sans-serif',
  Arial: 'Arial, Helvetica, "Liberation Sans", sans-serif',
  'Comic Sans MS': '"Comic Sans MS", "Comic Neue", "Chalkboard SE", cursive',
  'Times New Roman': '"Times New Roman", Times, "Liberation Serif", serif',
  Georgia: 'Georgia, "DejaVu Serif", serif',
  'Courier New': '"Courier New", Courier, "Liberation Mono", monospace',
  'Trebuchet MS': '"Trebuchet MS", "Lucida Grande", sans-serif',
  Impact: 'Impact, "Arial Black", "Haettenschweiler", sans-serif',
};

export const DEFAULT_FONT = 'Tahoma';

/** Colori consentiti: tavolozza in stile anni 2000, tutti leggibili su bianco. */
export const COLORS: Record<string, string> = {
  nero: '#000000',
  grigio: '#595959',
  bordeaux: '#800000',
  rosso: '#d40000',
  arancio: '#d35400',
  oliva: '#6b6b00',
  verde: '#008000',
  verdeacqua: '#007a7a',
  blu: '#0000cc',
  blunotte: '#000080',
  viola: '#800080',
  fucsia: '#c0007a',
  marrone: '#7a4a12',
  azzurro: '#0066cc',
};

export const DEFAULT_COLOR = 'nero';

/** Valori iniziali delle impostazioni della stanza. */
export const DEFAULT_SETTINGS = {
  partyName: 'Nene Chat',
  paused: false,
  photosEnabled: true,
  nudgesEnabled: true,
  /** Volume dei suoni sul proiettore, 0–100. */
  volume: 60,
  ended: false,
};
