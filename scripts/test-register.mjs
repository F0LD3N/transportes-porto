import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = path.join(ROOT_DIR, "src");

const loaderSource = `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC_DIR = ${JSON.stringify(SRC_DIR)};

function resolveCandidate(basePath) {
  for (const candidate of [
    basePath,
    basePath + ".ts",
    basePath + ".tsx",
    basePath + ".mjs",
    basePath + ".js",
    path.join(basePath, "index.ts"),
  ]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const target = resolveCandidate(path.join(SRC_DIR, specifier.slice(2)));
    if (target) {
      return {
        url: pathToFileURL(target).href,
        shortCircuit: true,
      };
    }
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL &&
    context.parentURL.startsWith("file://")
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const target = resolveCandidate(path.resolve(parentDir, specifier));
    if (target) {
      return {
        url: pathToFileURL(target).href,
        shortCircuit: true,
      };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".json")) {
    const raw = fs.readFileSync(fileURLToPath(url), "utf8");
    return {
      format: "module",
      shortCircuit: true,
      source: "export default " + raw + ";",
    };
  }
  return nextLoad(url, context);
}
`;

register(
  `data:text/javascript;base64,${Buffer.from(loaderSource).toString("base64")}`,
  pathToFileURL(__filenameFallback())
);

function __filenameFallback() {
  return fileURLToPath(import.meta.url);
}
