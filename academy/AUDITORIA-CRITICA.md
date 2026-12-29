# Academy — correções críticas

- A emissão usa o ambiente registrado durante a reserva, e a validação pública não promove certificados sandbox com base em comprovantes manuais. PDF novo de sandbox recebe a indicação de teste.
- Dispatcher de e-mail v28 aceita scheduler dedicado, com segredo exclusivo no Vault e RPCs limitados ao service_role. A seleção automática exclui a fila anterior à criação do segredo. Cron Supabase a cada 5 minutos, somente quando houver novos registros. Configuração Resend ainda pendente; sem ela, não há reivindicação de mensagens. Não reprocessar fila histórica sem revisão.
- A função academy_partner_reserve reserva créditos atomicamente, sem aprovar pagamento ou emitir PDF. Campanha fica inativa até integrar o benefício ao fluxo de emissão e homologar.
- Não converter registros antigos de sandbox para produção sem verificar sua origem.
