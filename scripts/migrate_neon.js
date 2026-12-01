const { Client } = require("pg");
const fs = require("fs");

const dbUrl = process.env.DATABASE_URL;
const sqlInit = fs.readFileSync("src/lib/db/init.sql", "utf-8");

async function main() {
  if (!dbUrl) {
    console.error("Set DATABASE_URL before running this script.");
    process.exit(1);
  }
  const client = new Client({ connectionString: dbUrl });
  try {
    await client.connect();
    console.log("Connected to Neon via pg Client.");
    await client.query(sqlInit);
    console.log("Tables successfully created on Neon!");

    const res = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
    console.log("Tables in database:", res.rows.map((r) => r.table_name));
  } catch (err) {
    console.error("Migration error:", err);
  } finally {
    await client.end();
  }
}

main();
