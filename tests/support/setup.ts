// Corre antes de cada ficheiro de testes, antes de qualquer import da aplicação:
// o Prisma (src/lib/db.ts) passa a usar a base de dados de teste.
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
} else {
  delete process.env.DATABASE_URL;
}
// Sem chave, os emails não são enviados (e os testes de integração substituem o envio).
delete process.env.RESEND_API_KEY;
process.env.APP_URL = "https://grupoamizade.test";
