import fs from "node:fs";
import Ajv from "ajv/dist/2020.js";
import YAML from "yaml";
// Download the official schema explicitly before offline validation.
const path = process.argv[2];
if (!path)
  throw new Error(
    "Usage: node scripts/validate-blueprint.mjs /path/to/render.yaml.json",
  );
const schema = JSON.parse(fs.readFileSync(path, "utf8"));
const validate = new Ajv({ strict: false, formats: { uri: true } }).compile(
  schema,
);
if (!validate(YAML.parse(fs.readFileSync("render.yaml", "utf8")))) {
  console.error(validate.errors);
  process.exit(1);
}
console.log("render.yaml passes the official Render JSON schema.");
