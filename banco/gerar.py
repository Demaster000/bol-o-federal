#!/usr/bin/env python3
# Junta todas as migrações em banco/instalar_banco.sql. Rode sempre que criar uma migração: python3 banco/gerar.py
import glob,re,os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'))
out=["-- Sorte Compartilhada: instalacao do banco do zero.",
"-- Rode UMA vez, em um projeto Supabase NOVO e vazio (SQL Editor > colar > Run).",
"-- Se algo falhar, nada e gravado: tudo roda em uma unica transacao.","BEGIN;",
"CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;",
"CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;",
"CREATE EXTENSION IF NOT EXISTS supabase_vault;","CREATE EXTENSION IF NOT EXISTS pgmq;"]
for f in sorted(glob.glob('supabase/migrations/*.sql')):
    s=open(f).read()
    s=re.sub(r"DO \$\$ BEGIN\s+IF NOT EXISTS \(SELECT 1 FROM pg_extension.*?END \$\$;","",s,flags=re.S)
    s=re.sub(r"(?im)^\s*CREATE EXTENSION[^;]*;","",s).strip()
    if s: out+=["\n-- ===== "+os.path.basename(f), s if s.splitlines()[-1].lstrip().startswith('--') or s.endswith(';') else s+';']
out.append("\nCOMMIT;")
open('banco/instalar_banco.sql','w').write("\n".join(out)+"\n")
