import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, Image, Loader2, MessageCircle } from 'lucide-react';
import AttachmentPicker from '@/components/AttachmentPicker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { canShareFile, loadAttachment, saveAttachment, shareFile } from '@/lib/attachment';
import { contactsApi, normalizePhone, parseList, showPhone, type Notice, type Queue } from '@/lib/contacts';
import { maskPhone } from '@/lib/guest';
import { comebackMessage, whatsappUrl } from '@/lib/messages';

const OPENED = 'sorte_aviso_aberto'; // última conversa aberta, para não perder a vez se a página recarregar
const readOpened = () => { try { return localStorage.getItem(OPENED) ?? ''; } catch { return ''; } };
const writeOpened = (v: string) => { try { localStorage.setItem(OPENED, v); } catch { /* navegação privada */ } };
const num = (n: number) => n.toLocaleString('pt-BR');

/** Avisa um cliente por vez. Quem envia é o administrador, no WhatsApp dele. */
const AdminNotices = () => {
  const { toast } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [list, setList] = useState<(ReturnType<typeof parseList> & { name: string }) | null>(null);
  const [consent, setConsent] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState(comebackMessage());
  const [file, setFile] = useState<File | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [opened, setOpened] = useState(readOpened);
  const [outPhone, setOutPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const done = useRef(new Set<string>());

  const fail = useCallback((e: unknown) => toast({ title: 'Não deu certo', description: e instanceof Error && !/fetch/i.test(e.message) ? e.message : 'Confira a internet e tente de novo.', variant: 'destructive' }), [toast]);
  const load = useCallback(async () => {
    try {
      const [count, active] = await Promise.all([contactsApi.count(), contactsApi.active()]);
      setTotal(count); setNotice(active);
      if (active) setQueue(await contactsApi.queue(active.id));
    } catch (e) { fail(e); }
  }, [fail]);
  useEffect(() => { load(); loadAttachment().then(setFile); }, [load]);

  const attach = (f: File | null) => { setFile(f); saveAttachment(f); };
  const readFile = async (f?: File) => {
    if (!f) return;
    const parsed = parseList(await f.text());
    setConsent(false); setList({ ...parsed, name: f.name });
  };
  const importList = async () => {
    if (!list) return;
    setProgress(0);
    try {
      const added = await contactsApi.import(list.phones, setProgress);
      toast({ title: `${num(added)} ${added === 1 ? 'número novo' : 'números novos'} na lista`, description: added < list.phones.length ? 'Os outros já estavam na lista ou pediram para sair.' : undefined });
      setList(null);
    } catch (e) { fail(e); }
    setProgress(null); load();
  };
  const start = async () => {
    setBusy(true);
    try { const n = await contactsApi.start(message.trim()); done.current.clear(); setNotice(n); setQueue(await contactsApi.queue(n.id)); } catch (e) { fail(e); }
    setBusy(false);
  };
  const finish = async () => {
    if (!notice || (queue && queue.remaining > 0 && !window.confirm(`Ainda faltam ${num(queue.remaining)} pessoas. Encerrar este aviso?`))) return;
    try { await contactsApi.finish(notice.id); setNotice(null); setQueue(null); attach(null); } catch (e) { fail(e); }
  };

  const phone = queue?.phones[0];
  const next = queue?.phones[1];
  const wasOpened = !!phone && !!notice && opened === `${notice.id}:${phone}`;
  const markOpened = (p?: string) => { const v = notice && p ? `${notice.id}:${p}` : ''; setOpened(v); writeOpened(v); };
  // abre na hora, com o número já definido: um link comum mudaria de destino ao passar para a próxima pessoa
  const chat = (p: string) => { if (notice) window.open(whatsappUrl(notice.message, p), '_blank', 'noopener'); };
  /** Registra o resultado da pessoa da vez e passa para a próxima. */
  const advance = async (status: 'sent' | 'skipped' | 'out') => {
    if (!notice || !queue || !phone) return;
    done.current.add(phone);
    const serverHasMore = queue.remaining > queue.phones.length;
    const rest = queue.phones.slice(1);
    setQueue({ phones: rest, remaining: queue.remaining - 1, sent: queue.sent + (status === 'sent' ? 1 : 0), today: queue.today + (status === 'sent' ? 1 : 0) });
    try {
      if (status === 'out') { await contactsApi.optOut(phone); setTotal((t) => (t === null ? t : t - 1)); } else await contactsApi.mark(notice.id, phone, status);
      // busca o próximo lote antes de acabar; quem já foi marcado aqui não volta para a tela
      if (rest.length <= 10 && serverHasMore) {
        const fresh = await contactsApi.queue(notice.id);
        setQueue((q) => (q ? { ...q, phones: fresh.phones.filter((p) => !done.current.has(p)) } : fresh));
      }
    } catch (e) { done.current.delete(phone); fail(e); load(); }
  };

  const removePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = normalizePhone(outPhone);
    if (!p) return toast({ title: 'Confira o telefone', description: 'Informe o DDD e o número.', variant: 'destructive' });
    try { await contactsApi.optOut(p); setOutPhone(''); toast({ title: `${showPhone(p)} não recebe mais avisos` }); load(); } catch (err) { fail(err); }
  };
  const clearList = async () => {
    if (!window.confirm('Apagar todos os números da lista? Quem pediu para sair continua bloqueado.')) return;
    try { await contactsApi.clear(); load(); } catch (e) { fail(e); }
  };

  return (
    <section className="space-y-5 rounded-2xl bg-card p-4 sm:p-5" aria-label="Avisar clientes">
      <div>
        <h2 className="font-display text-lg font-bold text-foreground">Avisar clientes</h2>
        <p className="mt-1 text-sm text-muted-foreground">Uma conversa por vez: o painel abre com a mensagem pronta e você envia. {total !== null && <strong className="text-foreground">{num(total)} {total === 1 ? 'número' : 'números'} na lista.</strong>}</p>
      </div>

      {notice && queue ? (
        <div className="space-y-4">
          <div>
            <p className="flex justify-between text-sm"><span className="font-semibold text-foreground">{num(queue.sent)} {queue.sent === 1 ? 'enviada' : 'enviadas'}</span><span className="text-muted-foreground">faltam {num(queue.remaining)}</span></p>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${queue.sent + queue.remaining ? (queue.sent / (queue.sent + queue.remaining)) * 100 : 100}%` }} /></div>
          </div>
          {queue.today >= 50 && <p className="rounded-xl bg-secondary p-3 text-sm text-secondary-foreground"><strong>{num(queue.today)} mensagens hoje.</strong> Continue amanhã: muitas seguidas podem bloquear seu número.</p>}

          {phone ? (
            <div className="space-y-3 rounded-xl border-2 border-border p-4">
              <p className="text-sm text-muted-foreground">{wasOpened ? 'Conversa aberta' : 'Próxima pessoa'}<span className="block font-display text-2xl font-extrabold text-foreground">{showPhone(phone)}</span></p>
              {wasOpened ? (
                <>
                  {file && (canShareFile(file)
                    ? <div><Button variant="outline" size="lg" className="w-full" onClick={() => shareFile(file)}><Image className="h-5 w-5" /> Enviar {file.type.startsWith('video/') ? 'o vídeo' : 'a foto'}</Button><p className="mt-1.5 text-sm text-muted-foreground">Envie o texto primeiro. Depois escolha o WhatsApp: a pessoa aparece no topo das conversas.</p></div>
                    : <p className="text-sm text-muted-foreground">Anexe {file.type.startsWith('video/') ? 'o vídeo' : 'a foto'} dentro da conversa, no WhatsApp.</p>)}
                  {next ? (
                    <Button size="lg" className="w-full font-bold" onClick={() => { chat(next); advance('sent'); markOpened(next); }}><MessageCircle className="h-5 w-5" /> Enviei. Abrir a próxima</Button>
                  ) : (
                    <Button size="lg" className="w-full font-bold" onClick={() => { advance('sent'); markOpened(); }}>Enviei</Button>
                  )}
                  <a href={whatsappUrl(notice.message, phone)} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center text-sm font-semibold text-primary underline underline-offset-4">Abrir esta conversa de novo</a>
                </>
              ) : (
                <Button size="lg" className="w-full font-bold" onClick={() => { chat(phone); markOpened(phone); }}><MessageCircle className="h-5 w-5" /> Abrir conversa</Button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="h-11" onClick={() => { advance('skipped'); markOpened(); }}>Pular</Button>
                <Button variant="outline" className="h-11" onClick={() => { advance('out'); markOpened(); }}>Não quer receber</Button>
              </div>
            </div>
          ) : (
            <p className="rounded-xl bg-accent p-4 font-semibold text-accent-foreground">{queue.sent > 0 ? 'Todos foram avisados.' : 'Ninguém na fila. Envie uma lista abaixo.'}</p>
          )}
          <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold text-foreground">Ver a mensagem</summary><p className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-foreground">{notice.message}</p></details>
          <Button variant={queue.remaining ? 'outline' : 'default'} className="h-11 w-full" onClick={finish}>{queue.remaining ? 'Encerrar este aviso' : 'Fazer outro aviso'}</Button>
        </div>
      ) : (total ?? 0) > 0 && (
        <div className="space-y-3">
          <Label htmlFor="notice-text">Mensagem</Label>
          <Textarea id="notice-text" maxLength={4000} className="min-h-48 text-base" value={message} onChange={(e) => setMessage(e.target.value)} />
          <AttachmentPicker id="notice-file" file={file} onChange={attach} />
          {!/sair/i.test(message) && <p className="text-sm text-warning">Inclua como a pessoa pode pedir para sair, por exemplo: responda SAIR.</p>}
          <Button size="lg" disabled={busy || !message.trim()} onClick={start} className="w-full font-bold">Começar com {num(total ?? 0)} {total === 1 ? 'pessoa' : 'pessoas'}</Button>
        </div>
      )}

      <div className="space-y-3 border-t border-border pt-4">
        <input ref={fileInput} type="file" accept=".txt,.csv,text/plain,text/csv" className="sr-only" aria-label="Lista de números" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
        {!list ? (
          <>
            <Button variant={total ? 'outline' : 'default'} size="lg" className="w-full" onClick={() => fileInput.current?.click()}><FileUp className="h-5 w-5" /> Enviar lista em TXT</Button>
            <p className="text-sm text-muted-foreground">Um número por linha, com DDD. Não tem limite de quantidade.</p>
          </>
        ) : (
          <div className="space-y-3 rounded-xl bg-muted p-4">
            <p className="truncate text-sm text-muted-foreground">{list.name}<span className="block font-display text-2xl font-extrabold text-foreground">{num(list.phones.length)} {list.phones.length === 1 ? 'número' : 'números'}</span></p>
            {(list.repeated > 0 || list.invalid.length > 0) && (
              <p className="text-sm text-foreground">
                {list.repeated > 0 && <span className="block">{num(list.repeated)} {list.repeated === 1 ? 'repetido, já retirado' : 'repetidos, já retirados'}.</span>}
                {list.invalid.length > 0 && <span className="block">{num(list.invalid.length)} {list.invalid.length === 1 ? 'linha' : 'linhas'} sem telefone válido: {list.invalid.slice(0, 3).join(', ')}{list.invalid.length > 3 && '...'}</span>}
              </p>
            )}
            {list.phones.length > 0 && (
              <label htmlFor="list-consent" className="flex cursor-pointer items-start gap-3 rounded-lg bg-card p-3">
                <Checkbox id="list-consent" checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5 h-5 w-5" />
                <span className="text-sm leading-snug text-foreground">Confirmo que estas pessoas são clientes e aceitaram receber mensagens do Sorte Compartilhada.</span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              {list.phones.length > 0 && <Button size="lg" className="flex-1 font-bold" disabled={!consent || progress !== null} onClick={importList}>{progress !== null ? <><Loader2 className="h-5 w-5 animate-spin" /> {num(progress)} de {num(list.phones.length)}</> : 'Adicionar à lista'}</Button>}
              <Button size="lg" variant="outline" disabled={progress !== null} onClick={() => setList(null)}>Cancelar</Button>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={removePhone} className="space-y-2 border-t border-border pt-4">
        <Label htmlFor="out-phone">Alguém pediu para sair?</Label>
        <div className="flex gap-2">
          <Input id="out-phone" type="tel" className="h-12 text-base" placeholder="(00) 00000-0000" value={outPhone} onChange={(e) => setOutPhone(maskPhone(e.target.value))} />
          <Button type="submit" variant="outline" className="h-12">Tirar</Button>
        </div>
        {!!total && <button type="button" onClick={clearList} className="min-h-11 text-sm font-semibold text-destructive underline underline-offset-4">Apagar a lista inteira</button>}
      </form>
    </section>
  );
};

export default AdminNotices;
