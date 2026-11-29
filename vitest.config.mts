import "dotenv/config"; // TEST_DATABASE_URL pode vir do .env
import path from "node:path";
import { defineConfig } from "vitest/config";

// Os testes correm em UTC, como o servidor da Vercel: as datas têm de bater certo
// na hora de Lisboa seja qual for o fuso do computador.
process.env.TZ = "UTC";

const root = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      "@": path.join(root, "src"),
      // "server-only" rebenta fora do Next.js; nos testes não faz nada.
      "server-only": path.join(root, "tests/support/empty.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/support/global-setup.ts"],
    setupFiles: ["tests/support/setup.ts"],
    // Os testes de integração partilham a mesma base de dados de teste.
    fileParallelism: false,
  },
});
