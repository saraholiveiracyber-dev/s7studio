# S7 Studio
1. Abra esta pasta no VS Code. Terminal: `npm install` e `npm run dev`.
2. No Supabase do projeto informado, SQL Editor > New query: execute setup.sql uma única vez.
3. Authentication > Users > Add user: crie sua conta administrativa com e-mail e senha e confirme o e-mail. Copie o UUID do usuário.
4. SQL Editor: execute `insert into public.studio_admins(id) values ('COLE-O-UUID-AQUI');` substituindo pelo UUID real.
5. Para cadastrar clientes pelo painel, publique a Edge Function. No terminal: `npx supabase login`, `npx supabase link --project-ref miflbeqglqrgrnuqfemh`, `npx supabase functions deploy studio-create-client --no-verify-jwt`. A função verifica o token e o papel administrativo internamente. Alternativamente, crie a função pelo Dashboard e copie index.ts.
6. Entre no portal com a conta administrativa, cadastre cliente, crie álbum e envie fotos. Teste em janela anônima com a conta cliente. Verifique que outro cliente não consegue acessar as fotos. Nunca compartilhe a service role key.
7. Para publicar: `npm run build`, hospede a pasta dist em hospedagem estática HTTPS.
Limites: JPG, PNG, WEBP até 50 MB por foto. Downloads individuais. Cadastro por e-mail e senha inicial. Não há recuperação de senha, exclusão de álbuns ou download ZIP nesta versão. URLs de visualização expiram em uma hora e podem ser compartilhadas durante sua validade. Não foram realizados testes no Supabase remoto. Verifique políticas existentes de Storage que possam conceder acesso amplo antes de usar fotos reais.
