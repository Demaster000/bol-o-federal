/** Guarda a foto ou o vídeo neste aparelho: o celular pode recarregar a página enquanto o WhatsApp está aberto. */
const open = () => new Promise<IDBDatabase>((ok, fail) => {
  const r = indexedDB.open('sorte-anexo', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('a');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
const run = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  try {
    const db = await open();
    return await new Promise<T>((ok, fail) => { const r = fn(db.transaction('a', mode).objectStore('a')); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  } catch { return undefined; } // navegação privada: fica só na memória
};
export const saveAttachment = (f: File | null) => run('readwrite', (s) => (f ? s.put(f, 'f') : s.delete('f')) as IDBRequest<unknown>);
export const loadAttachment = async () => (await run('readonly', (s) => s.get('f') as IDBRequest<File | undefined>)) ?? null;

export const canShareFile = (f: File) => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
/** Abre o "compartilhar" do celular. Devolve false se a pessoa desistiu ou o aparelho recusou. */
export const shareFile = async (f: File, text?: string) => {
  try { await navigator.share({ files: [f], ...(text ? { text } : {}) }); return true; } catch { return false; }
};
