import { loadDatabaseConfig } from "../db/config.js";
import { getPool } from "../db/pool.js";
import { ensurePermanentAdmin } from "../auth/admin-bootstrap.js";

async function main() {
  loadDatabaseConfig();
  getPool();

  const result = await ensurePermanentAdmin();
  if (!result.userId) {
    throw new Error(result.message);
  }
  console.log(result.message);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
