# QA com Chrome DevTools MCP — CreatorOS + ElectroLearn

Este conjunto prepara uma sessão de QA assistida por navegador para os dois produtos que vivem neste repositório. O MCP oficial do Chrome DevTools permite que um agente inspecione console, requests de rede, DOM, screenshots e comportamento de páginas.

## Configuração

O arquivo `.vscode/mcp.json` registra o servidor oficial `chrome-devtools-mcp` para clientes MCP compatíveis com VS Code. Reinicie/recarregue o cliente após adicionar a configuração e permita que ele inicie o Chrome isolado.

A configuração padrão usa `--isolated`: abre um perfil temporário separado do seu Chrome pessoal, desativa estatísticas de uso do MCP e não consulta CrUX. O perfil temporário é apagado ao encerrar a sessão.

## Alvos de QA

- **CreatorOS:** rota `/creatoros` no ambiente de preview autorizado.
- **ElectroLearn:** aplicação web principal no ambiente de preview autorizado.

Use os URLs de preview atuais fornecidos pelo proprietário. Não assuma que um domínio histórico ainda aponta para a versão correta.

## Roteiro inicial

Para cada aplicação:

1. Abrir o URL de preview e confirmar título, carregamento e viewport mobile.
2. Capturar erros e warnings do Console; anotar origem e stack trace.
3. Examinar Network: requests falhos, status HTTP, duração e CORS. Não copiar tokens, cookies, headers de autorização nem payloads privados para relatórios.
4. Verificar overflow horizontal, navegação, botões visíveis e estados vazios.
5. Testar apenas fluxos sem efeitos persistentes. Não enviar formulários reais, criar contas, alterar dados, pagar, publicar, agendar ou excluir.
6. Registrar cada falha com passos de reprodução, resultado esperado/observado e screenshot sem dados pessoais.

### CreatorOS

- Navegação entre Visão geral, Ideias, Pipeline, Agentes e Agenda.
- Botões de roteirização/produção/revisão: confirmar comportamento visual e erros; usar somente dados sintéticos e endpoints de teste.
- Layout responsivo e navegação mobile.

### ElectroLearn

- Login apenas com conta de teste autorizada; sem redefinir senha ou criar usuário.
- Navegação, níveis, quiz e telas de Tutor IA em ambiente de preview.
- Conversão, notícias e navegação mobile.
- Não iniciar checkout, cobrança, assinatura, webhook, upload de arquivos pessoais ou escrita em dados reais.

## Segurança

Chrome DevTools MCP pode ler e modificar o conteúdo do navegador conectado. Não conecte o perfil pessoal. Não mantenha aberto e-mail, banco, redes sociais, gerenciadores de senha ou outros sites privados.

Para testar uma sessão autenticada, prefira uma conta de teste e um perfil de Chrome separado. O modo de conexão a Chrome já em execução (`--autoConnect`) exige ativar Remote Debugging e conceder permissão no Chrome; isso dá ao agente acesso amplo a todas as abas desse perfil. Só use com um perfil dedicado ao QA, nunca com o perfil diário.

## Limites desta primeira etapa

Esta configuração registra o MCP local para um agente compatível. Ela não conecta automaticamente o ChatGPT desta conversa ao DevTools do seu computador. A execução de browser QA, relatório estruturado e eventual correção em branch são etapas seguintes; nenhuma alteração é publicada automaticamente.
