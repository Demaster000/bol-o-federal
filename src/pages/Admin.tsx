import { brl } from '@/lib/money';
import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Tables } from '@/integrations/supabase/types';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { Plus, Pencil, Trophy, Users, Ticket, DollarSign, Trash2, MessageSquare, Download, Copy, BarChart3, MoreVertical, Send, Lock, LockOpen } from 'lucide-react';
import AdminClaims from '@/components/AdminClaims';
import AdminMessages from '@/components/AdminMessages';
import SendMessageDialog, { type OutgoingMessage } from '@/components/SendMessageDialog';
import { poolMessage, resultMessage } from '@/lib/messages';
import AdminPix from '@/components/AdminPix';
import AdminMetrics from '@/components/AdminMetrics';
import AdminUsers from '@/components/AdminUsers';
import AdminSummary from '@/components/AdminSummary';
import PoolGames from '@/components/PoolGames';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { lotteryColor } from '@/lib/lottery';
import { gamesFromText, readGames } from '@/lib/games';
import { Navigate } from 'react-router-dom';

type PoolWithType = Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null };
type PurchaseWithProfile = Tables<'pool_purchases'> & { profile_name?: string; profile_phone?: string; guest?: boolean };

const DEFAULT_DESCRIPTION = `📋 COMO PARTICIPAR:

1️⃣ Clique em "Comprar Cota"
2️⃣ Escolha a quantidade de cotas desejada
3️⃣ Realize o pagamento via PIX (QR Code)
4️⃣ Aguarde a confirmação automática do pagamento
5️⃣ Pronto! Suas cotas estão garantidas! 🎉

🍀 Boa sorte a todos!`;

const EMPTY_FORM = {
  lottery_type_id: '',
  title: '',
  description: DEFAULT_DESCRIPTION,
  price_per_quota: '',
  prize_amount: '',
  draw_date: '',
  unlimited_quotas: false,
  total_quotas: '100',
  games: '',
  receipt_url: '',
};

const Admin = () => {
  const { user, isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [lotteryTypes, setLotteryTypes] = useState<Tables<'lottery_types'>[]>([]);
  const [pools, setPools] = useState<PoolWithType[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedPool, setSelectedPool] = useState<PoolWithType | null>(null);
  const [poolPurchases, setPoolPurchases] = useState<PurchaseWithProfile[]>([]);

  // Form state
  const [tab, setTab] = useState('pools');
  const [message, setMessage] = useState<OutgoingMessage | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [resultText, setResultText] = useState('');
  const [prizeAmount, setPrizeAmount] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [exportFields, setExportFields] = useState({ name: true, phone: true, quotas: true, paid: true, date: false });

  const exportParticipants = async () => {
    if (poolPurchases.length === 0) return;
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 15;
      const maxWidth = pageWidth - 2 * margin;
      let y = margin;

      // Title
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text('Relatório de Participantes', margin, y);
      y += 8;

      // Pool info
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`Bolão: ${selectedPool?.title ?? '—'}`, margin, y);
      y += 5;
      doc.text(`Data de exportação: ${new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, margin, y);
      y += 5;
      doc.text(`Total de participantes: ${poolPurchases.length}`, margin, y);
      y += 5;

      const totalQuotas = poolPurchases.reduce((s, p) => s + p.quantity, 0);
      const totalPaid = poolPurchases.reduce((s, p) => s + p.total_paid, 0);
      doc.text(`Total de cotas: ${totalQuotas}  |  Valor total: ${brl(totalPaid)}`, margin, y);
      y += 10;

      // Build headers & column configs
      const headers: string[] = [];
      const colKeys: string[] = [];
      if (exportFields.name) { headers.push('Nome'); colKeys.push('name'); }
      if (exportFields.phone) { headers.push('WhatsApp'); colKeys.push('phone'); }
      if (exportFields.quotas) { headers.push('Cotas'); colKeys.push('quotas'); }
      if (exportFields.paid) { headers.push('Valor Pago'); colKeys.push('paid'); }
      if (exportFields.date) { headers.push('Data'); colKeys.push('date'); }

      if (headers.length === 0) return;

      const colCount = headers.length;
      const colWidth = maxWidth / colCount;
      const rowHeight = 7;

      // Draw table header
      doc.setFillColor(30, 30, 40);
      doc.rect(margin, y, maxWidth, rowHeight, 'F');
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      headers.forEach((h, i) => {
        doc.text(h, margin + i * colWidth + 2, y + 5);
      });
      doc.setTextColor(0, 0, 0);
      y += rowHeight;

      // Draw rows
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      poolPurchases.forEach((p, idx) => {
        if (y + rowHeight > pageHeight - margin) {
          doc.addPage();
          y = margin;
          // Re-draw header on new page
          doc.setFillColor(30, 30, 40);
          doc.rect(margin, y, maxWidth, rowHeight, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(255, 255, 255);
          headers.forEach((h, i) => {
            doc.text(h, margin + i * colWidth + 2, y + 5);
          });
          doc.setTextColor(0, 0, 0);
          doc.setFont('helvetica', 'normal');
          y += rowHeight;
        }

        // Alternate row bg
        if (idx % 2 === 0) {
          doc.setFillColor(245, 245, 245);
          doc.rect(margin, y, maxWidth, rowHeight, 'F');
        }

        // Draw cell borders
        doc.setDrawColor(200, 200, 200);
        doc.rect(margin, y, maxWidth, rowHeight, 'S');

        const values: Record<string, string> = {
          name: p.profile_name ?? 'Usuário',
          phone: p.profile_phone ?? '—',
          quotas: String(p.quantity),
          paid: `${brl(p.total_paid)}`,
          date: new Date(p.created_at!).toLocaleDateString('pt-BR'),
        };

        colKeys.forEach((key, i) => {
          const text = values[key] ?? '';
          const truncated = text.length > 28 ? text.substring(0, 26) + '...' : text;
          doc.text(truncated, margin + i * colWidth + 2, y + 5);
        });

        y += rowHeight;
      });

      // Footer
      y += 5;
      if (y > pageHeight - 15) { doc.addPage(); y = margin; }
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.text('Documento gerado automaticamente pelo sistema Sorte Compartilhada.', margin, y);

      doc.save(`participantes_${selectedPool?.title?.replace(/\s+/g, '_') ?? 'bolao'}.pdf`);
    } catch (error) {
      console.error('Erro ao exportar PDF:', error);
    }
  };

  const fetchData = async () => {
    const [typesRes, poolsRes] = await Promise.all([
      supabase.from('lottery_types').select('*').order('name'),
      supabase.from('pools').select('*, lottery_types(*)').order('created_at', { ascending: false }),
    ]);
    if (typesRes.data) setLotteryTypes(typesRes.data);
    if (poolsRes.data) setPools(poolsRes.data as PoolWithType[]);
  };

  useEffect(() => {
    if (isAdmin) fetchData();
  }, [isAdmin]);

  if (authLoading) return null;
  if (!user || !isAdmin) return <Navigate to="/" replace />;

  // "1.234,56" ou "1234.56"
  const money = (t: string) => parseFloat(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);

  /** Para vender, o bolão precisa de data de sorteio, e as vendas fecham 5 horas antes dele. */
  const dateProblem = (date: string | null) =>
    !date ? 'Informe a data do sorteio. Sem ela, as vendas não fecham sozinhas.'
    : new Date(date).getTime() - 5 * 60 * 60 * 1000 <= Date.now() ? 'As vendas fecham 5 horas antes do sorteio, e esse prazo já passou. Confira a data.'
    : '';

  /** Confere o formulário de criar e editar. Devolve null (e avisa) se algo estiver errado. */
  const readForm = (selling: boolean, currentDate: string | null = null) => {
    const price = money(form.price_per_quota), prize = money(form.prize_amount), total = parseInt(form.total_quotas), link = form.receipt_url.trim();
    const drawDate = form.draw_date ? `${form.draw_date}:00-03:00` : null; // horário de Brasília
    // bolão já aberto pode ser ajustado depois do prazo, desde que a data não mude
    const sameDate = !!drawDate && !!currentDate && new Date(drawDate).getTime() === new Date(currentDate).getTime();
    const problem =
      !form.lottery_type_id ? 'Escolha a modalidade.'
      : !form.title.trim() ? 'Informe o título.'
      : !(price > 0) ? 'Informe o valor da cota.'
      : !(prize >= 0) ? 'Informe o prêmio estimado.'
      : !form.unlimited_quotas && !(total > 0) ? 'Informe o total de cotas.'
      : selling && !sameDate && dateProblem(drawDate) ? dateProblem(drawDate)
      : link && !/^https:\/\//i.test(link) ? 'O link do comprovante deve começar com https://'
      : '';
    if (problem) { toast({ title: 'Confira o formulário', description: problem, variant: 'destructive' }); return null; }
    return {
      lottery_type_id: form.lottery_type_id,
      title: form.title.trim(),
      description: form.description || null,
      price_per_quota: Math.round(price * 100) / 100,
      prize_amount: prize,
      draw_date: drawDate,
      unlimited_quotas: form.unlimited_quotas,
      total_quotas: form.unlimited_quotas ? 999999 : total,
      numbers: gamesFromText(form.games),
      receipt_url: link || null,
    };
  };

  const announce = (pool: Tables<'pools'>, title = 'Divulgar bolão') => setMessage({
    title, description: 'Confira o texto, abra o WhatsApp e escolha o grupo.',
    text: poolMessage(pool, lotteryTypes.find((l) => l.id === pool.lottery_type_id)?.name ?? 'Loteria'),
  });

  const handleStatus = async (pool: PoolWithType, status: 'open' | 'closed', message: string) => {
    const problem = status === 'open' ? dateProblem(pool.draw_date) : '';
    if (problem) {
      toast({ title: 'Confira a data do sorteio', description: problem, variant: 'destructive' });
      handleOpenEditDialog(pool);
      return;
    }
    const { error } = await supabase.from('pools').update({ status }).eq('id', pool.id);
    if (error) return toast({ title: 'Não deu certo', description: error.message, variant: 'destructive' });
    toast({ title: message });
    if (pool.status === 'draft') announce(pool, 'Bolão publicado! Avise o grupo');
    fetchData();
  };

  const copyParticipants = async () => {
    const byUser = new Map<string, { name: string; quotas: number }>();
    poolPurchases.forEach((p) => {
      const parts = (p.profile_name ?? 'Participante').trim().split(/\s+/);
      const name = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
      byUser.set(p.user_id, { name, quotas: (byUser.get(p.user_id)?.quotas ?? 0) + p.quantity });
    });
    const list = [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const text = `*${selectedPool?.title}*\nParticipantes: ${list.length} • Cotas: ${list.reduce((s, x) => s + x.quotas, 0)}\n\n${list.map((x, i) => `${i + 1}. ${x.name} - ${x.quotas} ${x.quotas === 1 ? 'cota' : 'cotas'}`).join('\n')}`;
    await navigator.clipboard.writeText(text);
    toast({ title: 'Lista copiada', description: 'Cole no grupo do WhatsApp.' });
  };

  const handleCreatePool = async (publish: boolean) => {
    const values = readForm(publish);    if (!values) return;
    setFormLoading(true);
    const { data: newPool, error } = await supabase.from('pools').insert({ ...values, status: publish ? 'open' : 'draft' }).select().single();
    
    setFormLoading(false);
    if (error) {
      console.error('Create pool error:', error);
      toast({ title: 'Erro', description: `Não foi possível criar o bolão: ${error.message}`, variant: 'destructive' });
    } else {
      toast({ title: publish ? 'Bolão publicado!' : 'Rascunho salvo', description: publish ? undefined : 'Só você vê. Publique quando estiver pronto.' });
      if (publish && newPool) announce(newPool, 'Bolão publicado! Avise o grupo');
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      fetchData();
    }
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setIsEditing(false);
  };

  const handleEditPool = async () => {
    if (!selectedPool) return;
    const values = readForm(selectedPool.status === 'open', selectedPool.draw_date);    if (!values) return;
    setFormLoading(true);
    const { error } = await supabase.from('pools').update(values).eq('id', selectedPool.id);
    setFormLoading(false);

    if (error) {
      console.error('Edit pool error:', error);
      toast({ title: 'Erro', description: `Não foi possível editar o bolão: ${error.message}`, variant: 'destructive' });
    } else {
      toast({ title: 'Bolão atualizado com sucesso!' });
      setEditOpen(false);
      resetForm();
      fetchData();
    }
  };

  const handleOpenEditDialog = (pool: PoolWithType) => {
    setSelectedPool(pool);
    // Convert stored UTC draw_date to BRT for datetime-local input
    let drawDateBRT = '';
    if (pool.draw_date) {
      const d = new Date(pool.draw_date);
      const brt = new Date(d.getTime() + 0); // already UTC
      // Format as local BRT: YYYY-MM-DDTHH:MM
      const formatted = brt.toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T').slice(0, 16);
      drawDateBRT = formatted;
    }
    setForm({
      lottery_type_id: pool.lottery_type_id,
      title: pool.title,
      description: pool.description || '',
      price_per_quota: String(pool.price_per_quota),
      prize_amount: String(pool.prize_amount || ''),
      draw_date: drawDateBRT,
      unlimited_quotas: pool.unlimited_quotas || false,
      total_quotas: String(pool.total_quotas || '100'),
      games: readGames(pool.numbers).map((g) => g.join(' ')).join('\n'),
      receipt_url: pool.receipt_url ?? '',
    });
    setIsEditing(true);
    setEditOpen(true);
  };

  const handlePublishResult = async () => {
    if (!selectedPool) return;
    if (!resultText.trim()) {
      toast({ title: 'Erro', description: 'Informe os números sorteados.', variant: 'destructive' });
      return;
    }

    // O prêmio estimado não pode virar prêmio real por esquecimento: o valor é sempre informado aqui
    const prizeVal = money(prizeAmount.trim());
    if (!(prizeVal >= 0)) {
      toast({ title: 'Informe o prêmio', description: 'Digite quanto o bolão recebeu. Se não ganhou, digite 0.', variant: 'destructive' });
      return;
    }
    const updateData = { result: { numbers: resultText.trim() }, status: 'drawn', prize_amount: prizeVal };

    setFormLoading(true);
    const { error } = await supabase.from('pools').update(updateData).eq('id', selectedPool.id);

    if (!error) {
      // Notify all users who bought quotas for this pool
      const { data: purchases } = await supabase
        .from('pool_purchases')
        .select('user_id')
        .eq('pool_id', selectedPool.id);
      if (purchases && purchases.length > 0) {
        const uniqueUserIds = [...new Set(purchases.map(p => p.user_id))];
        const notifications = uniqueUserIds.map(userId => ({
          user_id: userId,
          pool_id: selectedPool.id,
          message: `O resultado do bolão "${selectedPool.title}" foi publicado! Acesse Meus Bolões para ver seu prêmio.`,
        }));
        await supabase.from('notifications').insert(notifications);
      }
    }

    setFormLoading(false);
    if (error) {
      console.error('Publish result error:', error);
      toast({ title: 'Erro', description: `Falha ao publicar resultado: ${error.message}`, variant: 'destructive' });
    } else {
      toast({ title: 'Resultado publicado e usuários notificados!' });
      setMessage({ title: 'Resultado publicado! Avise o grupo', description: 'Confira o texto, abra o WhatsApp e escolha o grupo.', text: resultMessage(selectedPool.title, resultText.trim(), prizeVal) });
      setResultOpen(false);
      setResultText('');
      setPrizeAmount('');
      fetchData();
    }
  };

  const handleToggleLotteryType = async (lt: Tables<'lottery_types'>) => {
    await supabase.from('lottery_types').update({ active: !lt.active }).eq('id', lt.id);
    fetchData();
  };

  const handleViewPurchases = async (pool: PoolWithType) => {
    setSelectedPool(pool);
    const { data: purchases } = await supabase
      .from('pool_purchases')
      .select('*')
      .eq('pool_id', pool.id)
      .order('created_at', { ascending: false });
    if (purchases && purchases.length > 0) {
      const userIds = [...new Set(purchases.map(p => p.user_id))];
      const [{ data: profiles }, { data: guests }] = await Promise.all([
        supabase.from('profiles').select('*').in('user_id', userIds),
        supabase.from('guest_buyers').select('id, full_name, phone').in('id', userIds),
      ]);
      const profileMap = new Map(profiles?.map(p => [p.user_id, { name: p.full_name, phone: p.phone, guest: false }]) ?? []);
      guests?.forEach((g) => profileMap.set(g.id, { name: g.full_name, phone: g.phone.replace(/^55/, ''), guest: true }));
      setPoolPurchases(purchases.map(p => {
        const profile = profileMap.get(p.user_id);
        return { 
          ...p, 
          profile_name: profile?.name ?? undefined,
          profile_phone: profile?.phone ?? undefined,
          guest: profile?.guest,
        };
      }));
    } else {
      setPoolPurchases([]);
    }
    setDetailOpen(true);
  };

  const handleDeletePool = async (pool: PoolWithType) => {
    if (!window.confirm(`Tem certeza que deseja excluir o bolão "${pool.title}"? Esta ação não pode ser desfeita.`)) {
      return;
    }
    
    setFormLoading(true);
    const { error } = await supabase.from('pools').delete().eq('id', pool.id);
    setFormLoading(false);
    
    if (error) {
      console.error('Delete pool error:', error);
      toast({ title: 'Erro', description: `Falha ao excluir bolão: ${error.message}`, variant: 'destructive' });
    } else {
      toast({ title: 'Bolão excluído com sucesso!', description: 'O bolão foi removido e não aparecerá mais para os usuários.' });
      fetchData();
    }
  };

  const handleDuplicatePool = async (pool: PoolWithType) => {
    setFormLoading(true);
    const { data: copy, error } = await supabase.from('pools').insert({
      status: 'draft',
      lottery_type_id: pool.lottery_type_id,
      title: pool.title,
      description: pool.description,
      price_per_quota: pool.price_per_quota,
      prize_amount: pool.prize_amount,
      draw_date: null,
      unlimited_quotas: pool.unlimited_quotas,
      total_quotas: pool.total_quotas,
    }).select('*, lottery_types(*)').single();
    setFormLoading(false);
    if (error) {
      toast({ title: 'Erro', description: `Falha ao duplicar: ${error.message}`, variant: 'destructive' });
    } else {
      toast({ title: 'Rascunho criado', description: 'Confira o título e a data do sorteio antes de publicar.' });
      fetchData();
      handleOpenEditDialog(copy as PoolWithType);
    }
  };

  const statusLabel: Record<string, string> = {
    draft: 'Rascunho', open: 'Aberto', closed: 'Fechado', drawn: 'Sorteado', paid: 'Pago',
  };

  const statusColor: Record<string, string> = {
    draft: 'bg-muted text-foreground', open: 'bg-primary text-primary-foreground', closed: 'bg-secondary text-secondary-foreground',
    drawn: 'bg-accent text-accent-foreground', paid: 'bg-muted text-muted-foreground',
  };

  const formFields = (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Modalidade *</Label>
                <Select value={form.lottery_type_id} onValueChange={(v) => setForm({ ...form, lottery_type_id: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a modalidade" />
                  </SelectTrigger>
                  <SelectContent>
                    {lotteryTypes.filter(lt => lt.active).map((lt) => (
                      <SelectItem key={lt.id} value={lt.id}>{lt.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Título *</Label>
                <Input placeholder="Ex: Mega-Sena Concurso 2700" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Descrição</Label>
                <Textarea rows={5} placeholder="Detalhes do bolão..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Valor por cota (R$) *</Label>
                  <Input inputMode="decimal" placeholder="10,00" value={form.price_per_quota} onChange={(e) => setForm({ ...form, price_per_quota: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Prêmio estimado (R$) *</Label>
                  <Input inputMode="decimal" placeholder="130000000" value={form.prize_amount} onChange={(e) => setForm({ ...form, prize_amount: e.target.value })} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="draw-date">Data do sorteio *</Label>
                <Input id="draw-date" type="datetime-local" value={form.draw_date} onChange={(e) => setForm({ ...form, draw_date: e.target.value })} />
                <p className="text-sm text-muted-foreground">Horário de Brasília. As vendas fecham sozinhas 5 horas antes. Só o rascunho pode ficar sem data.</p>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border p-3 bg-muted/30">
                <div className="space-y-0.5">
                  <Label>Cotas Ilimitadas</Label>
                  <p className="text-xs text-muted-foreground">Permite vendas sem limite de estoque.</p>
                </div>
                <Switch 
                  checked={form.unlimited_quotas} 
                  onCheckedChange={(v) => setForm({ ...form, unlimited_quotas: v })} 
                />
              </div>

              {!form.unlimited_quotas && (
                <div className="space-y-2">
                  <Label>Total de Cotas *</Label>
                  <Input 
                    
                    type="number" 
                    placeholder="100" 
                    value={form.total_quotas} 
                    onChange={(e) => setForm({ ...form, total_quotas: e.target.value })} 
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="pool-games">Jogos do bolão</Label>
                <Textarea id="pool-games" className="font-mono" rows={5} placeholder={'Um jogo por linha:\n04 12 23 31 45 59\n07 11 20 33 48 60'} value={form.games} onChange={(e) => setForm({ ...form, games: e.target.value })} />
                <p className="text-xs text-muted-foreground">
                  {gamesFromText(form.games)?.games.length ?? 0} jogos. Ficam visíveis no site, e os acertos são marcados quando você publica o resultado. Pode preencher depois.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="pool-receipt">Link do comprovante das apostas</Label>
                <Input id="pool-receipt" inputMode="url" placeholder="https://..." value={form.receipt_url} onChange={(e) => setForm({ ...form, receipt_url: e.target.value })} />
                <p className="text-xs text-muted-foreground">Foto ou PDF no Google Drive, por exemplo, com acesso para qualquer pessoa com o link. Qualquer visitante poderá abrir.</p>
              </div>
            </div>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <div className="on-mata bg-mata text-white">
        <div className="container mx-auto flex items-center justify-between gap-3 px-4 pb-20 pt-5 md:pt-8">
          <h1 className="text-[1.75rem] font-extrabold leading-tight md:text-4xl">Painel</h1>
          <Button size="lg" onClick={() => { resetForm(); setCreateOpen(true); }} className="shrink-0 bg-secondary font-bold text-secondary-foreground hover:bg-secondary/90"><Plus className="h-5 w-5" /> Novo bolão</Button>
        </div>
      </div>
      <div className="container mx-auto -mt-14 w-full px-4 pb-10">
        <AdminSummary pools={pools} onOpen={setTab} />

        <Tabs value={tab} onValueChange={setTab} className="space-y-4 sm:space-y-6">
          <TabsList className="grid h-auto grid-cols-4 gap-1 rounded-2xl bg-card p-1.5 md:grid-cols-7">
            <TabsTrigger value="pools" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">Bolões</TabsTrigger>
            <TabsTrigger value="metrics" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">
              <BarChart3 className="mr-1 h-3 w-3 hidden sm:inline" />Métricas
            </TabsTrigger>
            <TabsTrigger value="users" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">
              <Users className="mr-1 h-3 w-3 hidden sm:inline" />Usuários
            </TabsTrigger>
            <TabsTrigger value="claims" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">
              <DollarSign className="mr-1 h-3 w-3 hidden sm:inline" />Pagamentos
            </TabsTrigger>
            <TabsTrigger value="lotteries" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">Modalidades</TabsTrigger>
            <TabsTrigger value="pix-settings" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">PIX</TabsTrigger>
            <TabsTrigger value="messages" className="min-h-11 rounded-xl px-1 text-[0.8rem] font-semibold sm:text-sm data-[state=active]:bg-mata data-[state=active]:text-white data-[state=active]:shadow-none">
              <MessageSquare className="mr-1 h-3 w-3 hidden sm:inline" />Mensagens
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pools">
            <div className="space-y-4">
              {pools.map((pool, i) => (
                <div
                  key={pool.id}
                  className="space-y-3 rounded-2xl border-l-8 bg-card p-4 sm:p-5"
                  style={{ borderLeftColor: lotteryColor(pool.lottery_types?.name) }}
                >
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold leading-snug text-foreground">{pool.title}</h3>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusColor[pool.status ?? 'open']}`}>
                        {statusLabel[pool.status ?? 'open']}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {pool.lottery_types?.name} • {brl(pool.price_per_quota)}/cota •{' '}
                      {pool.sold_quotas ?? 0} vendidas
                      {pool.prize_amount ? ` • Prêmio: ${brl(Number(pool.prize_amount))}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3 [&>button]:px-3">
                    {pool.status === 'draft' ? (
                      <Button className="bg-gradient-green text-primary-foreground hover:opacity-90" onClick={() => handleStatus(pool, 'open', 'Bolão publicado!')}>
                        <Send className="mr-2 h-4 w-4" /> Publicar
                      </Button>
                    ) : (
                      <Button variant="outline" onClick={() => handleViewPurchases(pool)}>
                        <Users className="mr-2 h-4 w-4" /> Participantes
                      </Button>
                    )}
                    {(pool.status === 'open' || pool.status === 'closed') && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSelectedPool(pool);
                          setResultText('');
                          setPrizeAmount('');
                          setResultOpen(true);
                        }}
                      >
                        <Trophy className="mr-2 h-4 w-4" /> Resultado
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="ml-auto" aria-label={`Mais opções de ${pool.title}`}><MoreVertical className="h-5 w-5" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56 border-border bg-card [&_[role=menuitem]]:min-h-10">
                        {pool.status === 'open' && <DropdownMenuItem onSelect={() => announce(pool)}><MessageSquare className="mr-2 h-4 w-4" /> Divulgar no grupo</DropdownMenuItem>}
                        {pool.status === 'drawn' && <DropdownMenuItem onSelect={() => setMessage({ title: 'Divulgar resultado', description: 'Confira o texto, abra o WhatsApp e escolha o grupo.', text: resultMessage(pool.title, String((pool.result as { numbers?: string } | null)?.numbers ?? ''), Number(pool.prize_amount) || 0) })}><MessageSquare className="mr-2 h-4 w-4" /> Divulgar resultado</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => handleOpenEditDialog(pool)}><Pencil className="mr-2 h-4 w-4" /> Editar</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => handleDuplicatePool(pool)} disabled={formLoading}><Copy className="mr-2 h-4 w-4" /> Duplicar</DropdownMenuItem>
                        {pool.status === 'open' && <DropdownMenuItem onSelect={() => handleStatus(pool, 'closed', 'Vendas encerradas.')}><Lock className="mr-2 h-4 w-4" /> Encerrar vendas</DropdownMenuItem>}
                        {pool.status === 'closed' && <DropdownMenuItem onSelect={() => handleStatus(pool, 'open', 'Vendas reabertas.')}><LockOpen className="mr-2 h-4 w-4" /> Reabrir vendas</DropdownMenuItem>}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => handleDeletePool(pool)} disabled={formLoading || (pool.sold_quotas ?? 0) > 0} className="text-destructive focus:text-destructive">
                          <Trash2 className="mr-2 h-4 w-4" /> {(pool.sold_quotas ?? 0) > 0 ? 'Tem vendas: não pode excluir' : 'Excluir'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              ))}
              {pools.length === 0 && (
                <div className="rounded-2xl bg-card p-12 text-center">
                  <p className="text-muted-foreground">Nenhum bolão criado ainda.</p>
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="metrics">
            <AdminMetrics />
          </TabsContent>

          <TabsContent value="users">
            <AdminUsers onSend={setMessage} />
          </TabsContent>

          <TabsContent value="claims">
            <AdminClaims />
          </TabsContent>

          <TabsContent value="lotteries">
            <div className="grid gap-3">
              {lotteryTypes.map((lt) => (
                <div key={lt.id} className="flex items-center justify-between rounded-2xl bg-card p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-4 w-4 rounded-full" style={{ backgroundColor: lt.color ?? '#666' }} />
                    <div>
                      <p className="font-display font-semibold text-foreground">{lt.name}</p>
                      <p className="text-xs text-muted-foreground">{lt.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{lt.active ? 'Ativo' : 'Inativo'}</span>
                    <Switch checked={lt.active ?? false} onCheckedChange={() => handleToggleLotteryType(lt)} />
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="pix-settings">
            <AdminPix />
          </TabsContent>

          <TabsContent value="messages">
            <AdminMessages openPools={pools.filter((p) => p.status === 'open').map((p) => ({ ...p, lottery: p.lottery_types?.name ?? 'Loteria' }))} onSend={setMessage} />
          </TabsContent>
        </Tabs>
      </div>

      <SendMessageDialog message={message} onClose={() => setMessage(null)} />

      {/* Create Pool Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg max-h-[90vh] flex flex-col p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg sm:text-xl">Criar Novo Bolão</DialogTitle>
            <DialogDescription className="text-muted-foreground text-xs sm:text-sm">Preencha os dados para criar um novo bolão.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto pr-4">
            {formFields}
          </div>
          <DialogFooter className="mt-4 gap-2 border-t border-border pt-4 sm:gap-0">
            
            <Button variant="outline" onClick={() => handleCreatePool(false)} disabled={formLoading}>Salvar rascunho</Button>
            <Button onClick={() => handleCreatePool(true)} disabled={formLoading} className="bg-gradient-green text-primary-foreground">
              {formLoading ? 'Salvando...' : 'Publicar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Result Dialog */}
      <Dialog open={resultOpen} onOpenChange={setResultOpen}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg max-h-[90vh] flex flex-col p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg sm:text-xl">Publicar Resultado</DialogTitle>
            <DialogDescription className="text-muted-foreground text-xs sm:text-sm">
              Informe os números sorteados para o bolão: {selectedPool?.title}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto pr-4">
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Números sorteados *</Label>
                <Input placeholder="Ex: 05 - 12 - 23 - 34 - 45 - 56" value={resultText} onChange={(e) => setResultText(e.target.value)} />
              </div>
              {selectedPool && resultText.trim() && <PoolGames key={selectedPool.id} pool={selectedPool} lotteryName={selectedPool.lottery_types?.name ?? ''} result={resultText} startOpen />}
              <div className="space-y-2">
                <Label>Prêmio total recebido pelo bolão (R$)</Label>
                <Input inputMode="decimal" placeholder="0,00" value={prizeAmount} onChange={(e) => setPrizeAmount(e.target.value)} />
                <p className="text-xs text-muted-foreground">Obrigatório. Use 0 se o bolão não ganhou. Cada participante verá a parte dele, já sem a taxa de 10%.</p>
              </div>
            </div>
          </div>
          <DialogFooter className="mt-4 gap-2 border-t border-border pt-4 sm:gap-0">
            <Button variant="outline" onClick={() => setResultOpen(false)}>Cancelar</Button>
            <Button onClick={handlePublishResult} disabled={formLoading} className="bg-gradient-gold text-secondary-foreground hover:opacity-90">
              {formLoading ? 'Publicando...' : 'Publicar Resultado'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail Dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg max-h-[85vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg sm:text-xl">Participantes do bolão</DialogTitle>
            <DialogDescription className="text-muted-foreground text-xs sm:text-sm">Informações e participantes do bolão.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-muted p-3 sm:p-4 space-y-1">
              <p className="text-lg font-bold leading-snug text-foreground">{selectedPool?.title}</p>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {selectedPool?.sold_quotas ?? 0} cotas vendidas •
                {brl(((selectedPool?.sold_quotas ?? 0) * (selectedPool?.price_per_quota ?? 0)))} arrecadado
              </p>
              {selectedPool?.result && (
                <p className="text-xs sm:text-sm font-medium text-primary">
                  Resultado: {(selectedPool.result as any).numbers}
                </p>
              )}
            </div>

            {/* Export section */}
            {poolPurchases.length > 0 && (
              <div className="rounded-lg border border-border p-3 space-y-3">
                <p className="text-xs sm:text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Download className="h-3.5 w-3.5" /> Exportar Participantes
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {[
                    { key: 'name' as const, label: 'Nome' },
                    { key: 'phone' as const, label: 'WhatsApp' },
                    { key: 'quotas' as const, label: 'Cotas' },
                    { key: 'paid' as const, label: 'Valor Pago' },
                    { key: 'date' as const, label: 'Data' },
                  ].map(field => (
                    <label key={field.key} className="flex items-center gap-1.5 cursor-pointer">
                      <Checkbox
                        checked={exportFields[field.key]}
                        onCheckedChange={(v) => setExportFields(prev => ({ ...prev, [field.key]: v === true }))}
                        className="h-3.5 w-3.5"
                      />
                      <span className="text-xs text-foreground">{field.label}</span>
                    </label>
                  ))}
                </div>
                <Button className="w-full" onClick={copyParticipants}>
                  <Copy className="mr-2 h-4 w-4" /> Copiar lista para o grupo
                </Button>
                <p className="text-xs text-muted-foreground">A lista leva só o primeiro nome, a inicial do sobrenome e as cotas.</p>
                <Button variant="outline" className="w-full" onClick={exportParticipants}>
                  <Download className="mr-1 h-3 w-3" /> Exportar PDF
                </Button>
              </div>
            )}

            <div>
              <h4 className="font-display font-semibold text-foreground mb-2 flex items-center gap-1.5 text-sm">
                <Users className="h-4 w-4" /> Participantes ({poolPurchases.length})
              </h4>
              <div className="max-h-60 overflow-auto space-y-2">
                {poolPurchases.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border border-border p-2 sm:p-3 text-xs sm:text-sm">
                    <div>
                      <p className="font-medium text-foreground text-xs sm:text-sm">{p.profile_name ?? 'Usuário'}{p.guest && <span className="ml-2 font-normal text-muted-foreground">sem conta</span>}</p>
                      <div className="flex flex-col">
                        <p className="text-xs sm:text-xs text-muted-foreground">
                          {new Date(p.created_at!).toLocaleDateString('pt-BR')}
                        </p>
                        {p.profile_phone && (
                          <p className="text-xs sm:text-xs text-primary font-medium flex items-center gap-1 mt-0.5">
                            <MessageSquare className="h-3 w-3" /> {p.profile_phone}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="flex items-center gap-1 text-xs">
                        <Ticket className="h-3 w-3" /> {p.quantity} cota(s)
                      </p>
                      <p className="text-xs sm:text-xs text-muted-foreground">{brl(p.total_paid)}</p>
                    </div>
                  </div>
                ))}
                {poolPurchases.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Nenhuma compra ainda.</p>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Pool Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg max-h-[90vh] flex flex-col p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg sm:text-xl">Editar Bolão</DialogTitle>
            <DialogDescription className="text-muted-foreground text-xs sm:text-sm">Atualize os dados do bolão.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto pr-4">
            {formFields}
          </div>
          <DialogFooter className="mt-4 gap-2 border-t border-border pt-4 sm:gap-0">
            <Button variant="outline" onClick={() => { setEditOpen(false); resetForm(); }}>Cancelar</Button>
            <Button onClick={handleEditPool} disabled={formLoading} className="bg-gradient-green text-primary-foreground">
              {formLoading ? 'Atualizando...' : 'Atualizar Bolão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Admin;
