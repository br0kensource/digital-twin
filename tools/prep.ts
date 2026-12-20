/*
 * Prep a survey bundle with the TypeScript port (no Python needed).
 * Usage: tsx tools/prep.ts <path/to/bundle> <out_dir> [--name FACILITY] [--no-aggregate]
 */
import { prepBundle } from "../src/backend/prep/prepBundle";

const args = process.argv.slice(2);
const aggregate = !args.includes("--no-aggregate");
const rest = args.filter((a) => a !== "--no-aggregate");
let name: string | undefined;
const i = rest.indexOf("--name");
if (i >= 0) {
  name = rest[i + 1];
  rest.splice(i, 2);
}
if (rest.length !== 2 || (i >= 0 && !name)) {
  console.error("usage: tsx tools/prep.ts <bundle> <out_dir> [--name FACILITY] [--no-aggregate]");
  process.exit(1);
}
const tags = prepBundle(rest[0], rest[1], { name, aggregate, log: (m) => console.log(`  ${m}`) });
console.log(`prepared ${tags.join(", ")} into ${rest[1]}`);
