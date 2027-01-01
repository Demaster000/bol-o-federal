import { useEffect, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const AttachmentPicker = ({ file, onChange, id }: { file: File | null; onChange: (f: File | null) => void; id: string }) => {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file) { setUrl(''); return; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <div>
      <input ref={input} id={id} type="file" accept="image/*,video/*" className="sr-only" aria-label="Foto ou vídeo" onChange={(e) => { const f = e.target.files?.[0]; if (f) onChange(f); e.target.value = ''; }} />
      {!file ? (
        <Button type="button" variant="outline" className="h-11" onClick={() => input.current?.click()}><Paperclip className="h-5 w-5" /> Anexar foto ou vídeo</Button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl bg-muted p-2">
          {url && (file.type.startsWith('video/') ? <video src={url} muted playsInline className="h-16 w-16 rounded-lg object-cover" /> : <img src={url} alt="" className="h-16 w-16 rounded-lg object-cover" />)}
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{file.name}<span className="block font-normal text-muted-foreground">{(file.size / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB</span></p>
          <Button type="button" variant="ghost" size="icon" aria-label="Tirar o anexo" onClick={() => onChange(null)}><X className="h-5 w-5" /></Button>
        </div>
      )}
    </div>
  );
};

export default AttachmentPicker;
