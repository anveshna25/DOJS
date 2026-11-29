const { execSync } = require("child_process");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const args = process.argv.slice(2).join(" ");
execSync(`npx prisma ${args}`, {
  cwd: path.resolve(__dirname, ".."),
  stdio: "inherit",
  env: process.env,
});
