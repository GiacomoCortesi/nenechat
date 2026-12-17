import { useEffect, useState } from 'preact/hooks';
import { icon, XpWindow } from './ui';

type PrivRole = 'admin' | 'screen';

/**
 * La chiave arriva nel frammento (#k=...), che il browser non invia mai al
 * server né nei log: la si scambia subito con un cookie HttpOnly e la si
 * toglie dalla barra degli indirizzi.
 */
async function login(role: PrivRole, key: string): Promise<boolean> {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role, key }),
    credentials: 'same-origin',
  });
  return res.ok;
}

async function check(role: PrivRole): Promise<boolean> {
  const res = await fetch(`/api/auth?role=${role}`, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) return false;
  const data = (await res.json()) as { ok: boolean };
  return data.ok;
}

export type AuthState = 'checking' | 'ok' | 'need-key' | 'offline';

export function useAuth(role: PrivRole): [AuthState, (key: string) => Promise<boolean>] {
  const [state, setState] = useState<AuthState>('checking');

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const hash = new URLSearchParams(location.hash.slice(1));
      const key = hash.get('k');
      if (key) {
        history.replaceState(null, '', location.pathname + location.search);
        try {
          if (await login(role, key)) {
            if (!cancelled) setState('ok');
            return;
          }
        } catch {
          /* si prova la verifica del cookie */
        }
      }
      for (let attempt = 0; ; attempt++) {
        try {
          const ok = await check(role);
          if (!cancelled) setState(ok ? 'ok' : 'need-key');
          return;
        } catch {
          if (!cancelled) setState('offline');
          await new Promise((r) => setTimeout(r, Math.min(10_000, 1000 * 2 ** attempt)));
        }
      }
    };
    void run();
    // Link con la chiave incollato in una scheda già aperta: cambia solo il frammento.
    const onHash = () => {
      const key = new URLSearchParams(location.hash.slice(1)).get('k');
      if (!key) return;
      history.replaceState(null, '', location.pathname + location.search);
      login(role, key)
        .then((ok) => !cancelled && ok && setState('ok'))
        .catch(() => {});
    };
    addEventListener('hashchange', onHash);
    return () => {
      cancelled = true;
      removeEventListener('hashchange', onHash);
    };
  }, [role]);

  const submit = async (key: string) => {
    try {
      const ok = await login(role, key);
      if (ok) setState('ok');
      return ok;
    } catch {
      return false;
    }
  };
  return [state, submit];
}

export function KeyForm({ title, onSubmit }: { title: string; onSubmit: (key: string) => Promise<boolean> }) {
  const [key, setKey] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <XpWindow title={title} iconName="key" class="key-window" controls={['close']}>
      <form
        class="key-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          const ok = await onSubmit(key);
          setBusy(false);
          setError(!ok);
        }}
      >
        <div class="key-row">
          <img src={icon('key')} alt="" />
          <p>Digita la chiave di accesso fornita dall'organizzatore.</p>
        </div>
        <label class="xp-label" for="key">
          Chiave:
        </label>
        <input
          id="key"
          type="password"
          class="xp-input"
          value={key}
          autoComplete="current-password"
          onInput={(e) => setKey(e.currentTarget.value)}
          autoFocus
        />
        {error && <p class="key-error">Chiave non valida. Riprova.</p>}
        <div class="xp-dialog-buttons">
          <button type="submit" class="xp-button default" disabled={!key || busy}>
            OK
          </button>
        </div>
      </form>
    </XpWindow>
  );
}
