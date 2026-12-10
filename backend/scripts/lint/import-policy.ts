import { builtinModules } from "node:module";
import path from "node:path";

export const SRC_DIR = path.resolve(import.meta.dirname, "../../src");

export const LAYERS = ["domain", "application", "infrastructure", "http"] as const;
export type Layer = (typeof LAYERS)[number];

export const ROOT_FILES = ["app.ts", "composition.ts", "deps.ts"];
export const MODULE_ROOT_FILE = "module.ts";

type Area =
  "module" | "module-root" | "shared" | "shared-root" | "platform" | "testing" | "bridges" | "root" | "outside";

export interface Location {
  readonly area: Area;
  readonly file: string;
  readonly module?: string;
  readonly layer?: string;
  readonly rest?: string;
  readonly test: boolean;
}

interface Target extends Location {
  readonly legacyMjs: boolean;
}

const BUILTINS = new Set(builtinModules);
const PLATFORM_PACKAGES = /^(?:cloudflare:|hono(?:\/|$)|@hono\/)/;
const BRIDGE_FILE = /^modules\/[^/]+\/infrastructure\/legacy-(?:bridge|slot)\.ts$/;
const BRIDGE_HELPERS: ReadonlySet<string> = new Set(["bridges/legacy-env.ts", "bridges/legacy-accounts.ts"]);
const NODE_FREE: ReadonlySet<Area> = new Set(["module", "module-root", "shared", "shared-root", "bridges", "root"]);

export function locate(relative: string): Location {
  const file = relative.split(path.sep).join("/");
  const test = file.endsWith(".test.ts");
  const parts = file.split("/");
  const [first, second, third] = parts;
  if (file.startsWith("../") || path.isAbsolute(file)) return { area: "outside", file, test };
  if (first === "modules" && second) {
    if (parts.length === 3) return { area: "module-root", module: second, file, test };
    return { area: "module", module: second, layer: third, rest: parts.slice(3).join("/"), file, test };
  }
  if (first === "shared") {
    return parts.length === 2
      ? { area: "shared-root", file, test }
      : { area: "shared", layer: second, rest: parts.slice(2).join("/"), file, test };
  }
  if (first === "platform") return { area: "platform", file, test };
  if (first === "testing") return { area: "testing", file, test };
  if (first === "bridges") return { area: "bridges", file, test };
  return { area: "root", file, test };
}

const unrestricted = (from: Location) => from.test || ["platform", "testing", "outside"].includes(from.area);
const freeToImport = (from: Location) => from.test || ["testing", "outside"].includes(from.area);

const sharedIn = (to: Target, ...layers: Layer[]) => to.area === "shared" && layers.includes(to.layer as Layer);
const sharedAny = (to: Target) => to.area === "shared" || to.area === "shared-root";
const config = (to: Target) => to.file === "shared/config.ts";
const ownLayer = (from: Location, to: Target, ...layers: Layer[]) =>
  to.area === "module" && to.module === from.module && layers.includes(to.layer as Layer);
const anyPublicApi = (to: Target) => to.area === "module" && to.layer === "application" && to.rest === "public.ts";
const otherPublicApi = (from: Location, to: Target) => anyPublicApi(to) && to.module !== from.module;

function moduleLayerAllowed(from: Location, to: Target): boolean {
  switch (from.layer) {
    case "domain":
      return ownLayer(from, to, "domain") || sharedIn(to, "domain");
    case "application":
      return (
        ownLayer(from, to, "domain", "application") ||
        sharedIn(to, "domain", "application") ||
        config(to) ||
        otherPublicApi(from, to)
      );
    case "http":
      return (
        ownLayer(from, to, "domain", "application", "http") ||
        sharedIn(to, "domain", "application", "http") ||
        config(to) ||
        otherPublicApi(from, to)
      );
    case "infrastructure":
      return (
        ownLayer(from, to, "domain", "application", "infrastructure") ||
        sharedIn(to, "domain", "application", "infrastructure") ||
        config(to) ||
        otherPublicApi(from, to) ||
        (BRIDGE_FILE.test(from.file) && (BRIDGE_HELPERS.has(to.file) || to.legacyMjs))
      );
    default:
      return false;
  }
}

function sharedLayerAllowed(from: Location, to: Target): boolean {
  switch (from.layer) {
    case "domain":
      return sharedIn(to, "domain");
    case "application":
      return sharedIn(to, "domain", "application") || config(to);
    case "infrastructure":
      return sharedIn(to, "domain", "application", "infrastructure") || config(to);
    case "http":
      return sharedIn(to, "domain", "application", "http") || config(to);
    default:
      return false;
  }
}

function rootAllowed(from: Location, to: Target): boolean {
  switch (from.file) {
    case "app.ts":
      return sharedAny(to) || to.file === "deps.ts";
    case "deps.ts":
      return sharedIn(to, "application") || config(to) || anyPublicApi(to);
    case "composition.ts":
      return (
        sharedIn(to, "application") ||
        to.file === "deps.ts" ||
        to.area === "module-root" ||
        to.file === "bridges/legacy-slots.ts"
      );
    default:
      return false;
  }
}

function allowed(from: Location, to: Target): boolean {
  switch (from.area) {
    case "module":
      return moduleLayerAllowed(from, to);
    case "module-root":
      return (to.area === "module" && (to.module === from.module || otherPublicApi(from, to))) || sharedAny(to);
    case "shared":
      return sharedLayerAllowed(from, to);
    case "bridges":
      return sharedAny(to) || to.area === "bridges" || to.area === "module-root" || anyPublicApi(to) || to.legacyMjs;
    case "root":
      return rootAllowed(from, to);
    case "platform":
      return to.area === "platform" || sharedAny(to) || (to.area === "root" && ROOT_FILES.includes(to.file));
    default:
      return false;
  }
}

const packageName = (specifier: string): string => {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? specifier);
};

function checkBare(from: Location, specifier: string): string | null {
  if (specifier.startsWith("node:"))
    return NODE_FREE.has(from.area) && !from.test ? "node: built-ins are for src/platform and src/testing only" : null;
  if (BUILTINS.has(specifier) || BUILTINS.has(packageName(specifier)))
    return `built-in "${specifier}" must use the node: prefix and is for src/platform and src/testing only`;
  if (unrestricted(from)) return null;
  if (PLATFORM_PACKAGES.test(specifier)) return `"${specifier}" is for src/platform only`;
  const pure = from.layer === "domain";
  if (packageName(specifier) === "zod" && !pure) return null;
  return `package "${specifier}" is not allowed in ${from.file}`;
}

export interface ImportCheck {
  readonly from: string;
  readonly specifier: string | null;
}

export function checkImport({ from, specifier }: ImportCheck): string | null {
  const source = locate(from);
  if (specifier === null) return unrestricted(source) ? null : "dynamic import() must use a string literal";
  if (!specifier.startsWith(".")) return checkBare(source, specifier);
  if (freeToImport(source)) return null;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(source.file), specifier));
  const target: Target = { ...locate(resolved), legacyMjs: specifier.endsWith(".mjs") };
  return allowed(source, target) ? null : `${source.file} may not import ${resolved}`;
}
