import { createHash } from "node:crypto";
import {
  lstat,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";

const PROJECT_CONTRACTS = "docs/new-paradigm/contracts";
const OVERVIEW_PATH = `${PROJECT_CONTRACTS}/overview.md`;
const SCHEMA_VERSION = "2.0";
const DEPENDENCY_TYPES = new Set([
  "synchronous-call",
  "asynchronous-event",
  "data-reference",
  "lifecycle"
]);
const SOURCE_EXTENSIONS = new Set([
  ".c", ".cc", ".cpp", ".cs", ".cxx", ".go", ".h", ".hh", ".hpp",
  ".java", ".js", ".jsx", ".kt", ".kts", ".mjs", ".cjs", ".php", ".py",
  ".rb", ".rs", ".swift", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte"
]);
const EXCLUDED_DIRECTORIES = new Set([
  ".git", ".new-paradigm", "build", "coverage", "dist", "docs", "fixture",
  "fixtures", "generated", "node_modules", "out", "target", "test", "tests",
  "__tests__", "vendor", "vendors"
]);
const EXIT = {
  INVALID_ARGUMENTS: 2,
  CONTRACT_PARSE_ERROR: 2,
  PATH_ESCAPE_BLOCKED: 2,
  IO_FAILURE: 2,
  SOURCE_MAPPING_INVALID: 1,
  DEPENDENCY_INVALID: 1,
  OVERVIEW_STALE: 1
};

export const defaultIo = { lstat, readFile, readdir, realpath, rename, rm, stat, writeFile };
export const EMPTY_SOURCE_DIGEST = createHash("sha256").update("").digest("hex");

const compare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const slash = (value) => value.split(path.sep).join("/");

export class OverviewError extends Error {
  constructor(code, message, pathValue = "") {
    super(message);
    this.name = "OverviewError";
    this.code = code;
    this.path = pathValue;
  }
}

function issue(code, pathValue, message) {
  return { code, path: pathValue, message };
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function projectRelative(project, file) {
  return slash(path.relative(project, file));
}

function unsafeRelative(value) {
  return typeof value !== "string" ||
    !value ||
    value.includes("\0") ||
    value.includes("\\") ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value) ||
    value.split("/").some((part) => !part || part === "." || part === "..");
}

function sourceDigest(contracts) {
  const hash = createHash("sha256");
  for (const contract of contracts) {
    hash.update(`${contract.path}\n`, "utf8");
    hash.update(contract.bytes);
    hash.update("\n");
  }
  return contracts.length ? hash.digest("hex") : EMPTY_SOURCE_DIGEST;
}

function buildReport({ operation, project, contracts, status, issues, outputPath }) {
  const sortedIssues = [...issues].sort((left, right) =>
    compare(left.code, right.code) ||
    compare(left.path, right.path) ||
    compare(left.message, right.message));
  return {
    schemaVersion: SCHEMA_VERSION,
    operation,
    project,
    inputs: contracts.map((contract) => ({
      kind: contract.kind,
      source: contract.source ?? null,
      id: contract.id ?? null,
      type: contract.type ?? null,
      path: contract.path
    })),
    sourceDigest: sourceDigest(contracts),
    status,
    issues: sortedIssues,
    outputPath,
    exitCode: sortedIssues.reduce((code, item) => Math.max(code, EXIT[item.code] ?? 2), 0)
  };
}

function argumentReport(operation, project, message) {
  return buildReport({
    operation: operation === "check" ? "check" : "generate",
    project,
    contracts: [],
    status: "rejected",
    issues: [issue("INVALID_ARGUMENTS", "", message)],
    outputPath: null
  });
}

export async function resolveProject(io, project) {
  if (!project) throw new OverviewError("INVALID_ARGUMENTS", "项目路径缺失");
  try {
    const resolved = await io.realpath(path.resolve(project));
    if (!(await io.stat(resolved)).isDirectory()) throw new Error("不是目录");
    return resolved;
  } catch {
    throw new OverviewError("INVALID_ARGUMENTS", `项目路径无法访问: ${project}`);
  }
}

function parseHeader(text) {
  let title = "";
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## ")) break;
    if (!title) {
      const heading = line.match(/^#\s+(.+?)\s*$/);
      if (heading) {
        title = heading[1];
        continue;
      }
    }
    const field = line.match(/^>\s*([^：:]+)\s*[：:]\s*(.*)$/);
    if (field) fields[field[1].trim()] = field[2].trim();
  }
  return { title, fields };
}

function dependencyBlocks(text) {
  return [...text.matchAll(
    /^```yaml contract-dependencies[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm
  )].map((match) => match[1]);
}

async function collectMarkdown(io, directory, project, issues) {
  const files = [];
  let entries;
  try {
    entries = await io.readdir(directory, { withFileTypes: true });
  } catch (error) {
    throw new OverviewError("IO_FAILURE", `无法读取契约目录: ${error.message}`, PROJECT_CONTRACTS);
  }
  for (const entry of [...entries].sort((left, right) => compare(left.name, right.name))) {
    if (entry.name === "overview.md") continue;
    const full = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      issues.push(issue(
        "PATH_ESCAPE_BLOCKED",
        projectRelative(project, full),
        "契约扫描不跟随符号链接"
      ));
    } else if (entry.isDirectory()) {
      files.push(...await collectMarkdown(io, full, project, issues));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      files.push(full);
    }
  }
  return files;
}

function generatedSource(name) {
  return name.includes(".generated.") ||
    name.endsWith(".min.js") ||
    name.endsWith(".min.css") ||
    /\.d\.(?:ts|mts|cts)$/.test(name);
}

function testSource(name) {
  return /\.(?:test|spec)\.[^.]+$/.test(name) ||
    /_test\.go$/.test(name) ||
    /^test_.*\.py$/.test(name);
}

async function scanSources(io, directory, project) {
  const sources = [];
  let entries;
  try {
    entries = await io.readdir(directory, { withFileTypes: true });
  } catch (error) {
    throw new OverviewError("IO_FAILURE", `无法扫描源码: ${error.message}`, projectRelative(project, directory));
  }
  for (const entry of [...entries].sort((left, right) => compare(left.name, right.name))) {
    const full = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRECTORIES.has(entry.name.toLowerCase())) {
        sources.push(...await scanSources(io, full, project));
      }
      continue;
    }
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (!SOURCE_EXTENSIONS.has(path.extname(lower)) || generatedSource(lower) || testSource(lower)) continue;
    sources.push(projectRelative(project, full));
  }
  return sources.sort(compare);
}

async function resolveProjectFile(io, project, relativePath) {
  if (unsafeRelative(relativePath)) return { unsafe: true };
  const candidate = path.resolve(project, ...relativePath.split("/"));
  if (!inside(project, candidate)) return { unsafe: true };
  const parts = relativePath.split("/");
  let current = project;
  for (const part of parts) {
    current = path.join(current, part);
    let info;
    try {
      info = await io.lstat(current);
    } catch (error) {
      if (error.code === "ENOENT") return { missing: true };
      throw new OverviewError("IO_FAILURE", `无法检查路径: ${error.message}`, relativePath);
    }
    if (info.isSymbolicLink()) {
      const resolved = await io.realpath(current);
      if (!inside(project, resolved)) return { unsafe: true };
      current = resolved;
    }
  }
  try {
    const resolved = await io.realpath(current);
    const info = await io.stat(resolved);
    return { file: resolved, isFile: info.isFile() };
  } catch (error) {
    if (error.code === "ENOENT") return { missing: true };
    throw new OverviewError("IO_FAILURE", `无法定位路径: ${error.message}`, relativePath);
  }
}

function parseDependencies(contract, issues) {
  const blocks = dependencyBlocks(contract.text);
  if (!blocks.length) return [];
  if (blocks.length !== 1) {
    issues.push(issue("CONTRACT_PARSE_ERROR", contract.path, "结构化依赖声明必须唯一"));
    return [];
  }
  const document = parseDocument(blocks[0], { uniqueKeys: true, strict: true });
  if (document.errors.length) {
    issues.push(issue(
      "CONTRACT_PARSE_ERROR",
      contract.path,
      `结构化依赖声明无法解析: ${document.errors[0].message}`
    ));
    return [];
  }
  const data = document.toJS({ maxAliasCount: 0 });
  if (!Array.isArray(data)) {
    issues.push(issue("CONTRACT_PARSE_ERROR", contract.path, "结构化依赖声明必须是数组"));
    return [];
  }
  const dependencies = [];
  const seen = new Set();
  for (const [index, item] of data.entries()) {
    const label = `依赖 ${index + 1}`;
    const allowed = new Set([
      "target_source", "target_contract", "type", "required",
      "interaction", "failure", "consistency"
    ]);
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      issues.push(issue("CONTRACT_PARSE_ERROR", contract.path, `${label} 必须是对象`));
      continue;
    }
    const unknown = Object.keys(item).filter((key) => !allowed.has(key));
    const valid = typeof item.target_source === "string" &&
      typeof item.target_contract === "string" &&
      DEPENDENCY_TYPES.has(item.type) &&
      typeof item.required === "boolean" &&
      typeof item.interaction === "string" &&
      item.interaction.trim() &&
      (item.failure === undefined || typeof item.failure === "string") &&
      (item.consistency === undefined || typeof item.consistency === "string") &&
      !unknown.length;
    if (!valid) {
      issues.push(issue("CONTRACT_PARSE_ERROR", contract.path, `${label} 字段无效`));
      continue;
    }
    const dependency = {
      source: contract.source,
      sourceContract: contract.path,
      targetSource: item.target_source,
      targetContract: item.target_contract,
      type: item.type,
      required: item.required,
      interaction: item.interaction.trim(),
      failure: item.failure?.trim() ?? "",
      consistency: item.consistency?.trim() ?? ""
    };
    const key = [
      dependency.source,
      dependency.targetSource,
      dependency.type,
      dependency.interaction
    ].join("\0");
    if (seen.has(key)) {
      issues.push(issue("DEPENDENCY_INVALID", contract.path, `${label} 重复声明`));
      continue;
    }
    seen.add(key);
    dependencies.push(dependency);
  }
  return dependencies;
}

async function analyze(io, project) {
  const contractsRoot = path.join(project, "docs", "new-paradigm", "contracts");
  let contractsReal;
  try {
    contractsReal = await io.realpath(contractsRoot);
  } catch (error) {
    if (error.code === "ENOENT") {
      const scannedSources = await scanSources(io, project, project);
      return {
        contracts: [],
        fileContracts: [],
        legacyContracts: [],
        dependencies: [],
        issues: scannedSources.map((source) =>
          issue("SOURCE_MAPPING_INVALID", source, "受治理目标代码文件缺少生效文件契约"))
      };
    }
    throw new OverviewError("IO_FAILURE", `无法读取契约目录: ${error.message}`, PROJECT_CONTRACTS);
  }
  if (!inside(project, contractsReal)) {
    return {
      contracts: [],
      fileContracts: [],
      legacyContracts: [],
      dependencies: [],
      issues: [issue("PATH_ESCAPE_BLOCKED", PROJECT_CONTRACTS, "契约目录符号链接越界")]
    };
  }

  const issues = [];
  const files = await collectMarkdown(io, contractsReal, project, issues);
  const contracts = [];
  const fileContracts = [];
  const legacyContracts = [];

  for (const file of files) {
    let bytes;
    try {
      bytes = await io.readFile(file);
    } catch (error) {
      throw new OverviewError("IO_FAILURE", `无法读取契约: ${error.message}`, projectRelative(project, file));
    }
    const text = bytes.toString("utf8").replace(/^\uFEFF/, "");
    const header = parseHeader(text);
    if (header.fields["文档状态"] !== "生效") continue;
    const contractPath = projectRelative(project, file);
    const scope = (header.fields["适用范围"] ?? "").replace(/\s+/g, " ").trim();
    const destination = header.fields["目标代码文件"] ?? header.fields["源文件"];
    if (destination) {
      const source = destination.replace(/^`|`$/g, "");
      const expected = `${PROJECT_CONTRACTS}/${source}.md`;
      const errors = [];
      if (!header.title) errors.push("缺少标题");
      if (!scope) errors.push("缺少适用范围");
      if (unsafeRelative(source)) errors.push("目标代码文件路径不安全");
      if (contractPath !== expected) errors.push(`契约路径应为 ${expected}`);
      if (errors.length) {
        issues.push(issue("CONTRACT_PARSE_ERROR", contractPath, errors.join("；")));
        continue;
      }
      const resolved = await resolveProjectFile(io, project, source);
      if (resolved.unsafe) {
        issues.push(issue("PATH_ESCAPE_BLOCKED", contractPath, `目标代码文件路径越界: ${source}`));
        continue;
      }
      if (!resolved.missing && !resolved.isFile) {
        issues.push(issue("SOURCE_MAPPING_INVALID", contractPath, `目标代码文件存在但不是普通文件: ${source}`));
        continue;
      }
      const contract = {
        kind: "file",
        source,
        sourceReal: resolved.file ?? path.resolve(project, ...source.split("/")),
        path: contractPath,
        link: slash(path.relative(contractsRoot, file)),
        capability: header.fields["所属产品能力"] ?? "未声明",
        scope,
        title: header.title,
        bytes,
        text
      };
      contracts.push(contract);
      fileContracts.push(contract);
    } else if (
      header.fields["契约类型"] === "能力契约" ||
      header.fields["契约类型"] === "协作契约"
    ) {
      const id = header.fields["契约标识"] ?? "";
      const errors = [];
      if (!id) errors.push("缺少契约标识");
      if (!header.title) errors.push("缺少标题");
      if (!scope) errors.push("缺少适用范围");
      if (errors.length) {
        issues.push(issue("CONTRACT_PARSE_ERROR", contractPath, errors.join("；")));
        continue;
      }
      const contract = {
        kind: "legacy",
        id,
        type: header.fields["契约类型"],
        path: contractPath,
        link: slash(path.relative(contractsRoot, file)),
        scope,
        title: header.title,
        bytes,
        text
      };
      contracts.push(contract);
      legacyContracts.push(contract);
    }
  }

  contracts.sort((left, right) => compare(left.path, right.path));
  fileContracts.sort((left, right) => compare(left.source, right.source));
  legacyContracts.sort((left, right) =>
    compare(left.type, right.type) || compare(left.id, right.id) || compare(left.path, right.path));

  const bySource = new Map();
  const bySourceReal = new Map();
  for (const contract of fileContracts) {
    if (bySource.has(contract.source) || bySourceReal.has(contract.sourceReal)) {
      issues.push(issue("SOURCE_MAPPING_INVALID", contract.path, `目标代码文件存在多个生效契约: ${contract.source}`));
    } else {
      bySource.set(contract.source, contract);
      bySourceReal.set(contract.sourceReal, contract);
    }
  }
  const seenLegacyIds = new Set();
  for (const contract of legacyContracts) {
    if (seenLegacyIds.has(contract.id)) {
      issues.push(issue("CONTRACT_PARSE_ERROR", contract.path, `Legacy 契约标识重复: ${contract.id}`));
    }
    seenLegacyIds.add(contract.id);
  }

  for (const source of await scanSources(io, project, project)) {
    if (!bySource.has(source)) {
      issues.push(issue("SOURCE_MAPPING_INVALID", source, "受治理目标代码文件缺少生效文件契约"));
    }
  }

  const dependencies = fileContracts.flatMap((contract) => parseDependencies(contract, issues));
  dependencies.sort((left, right) =>
    compare(left.source, right.source) ||
    compare(left.targetSource, right.targetSource) ||
    compare(left.type, right.type) ||
    compare(left.interaction, right.interaction));

  for (const dependency of dependencies) {
    if (unsafeRelative(dependency.targetSource) || unsafeRelative(dependency.targetContract)) {
      issues.push(issue(
        "PATH_ESCAPE_BLOCKED",
        dependency.sourceContract,
        `依赖目标路径不安全: ${dependency.targetSource}`
      ));
      continue;
    }
    const expectedContract = `${PROJECT_CONTRACTS}/${dependency.targetSource}.md`;
    if (dependency.targetContract !== expectedContract) {
      issues.push(issue(
        "DEPENDENCY_INVALID",
        dependency.sourceContract,
        `依赖契约路径应为 ${expectedContract}`
      ));
      continue;
    }
    const target = bySource.get(dependency.targetSource);
    if (!target || target.path !== dependency.targetContract) {
      issues.push(issue(
        "DEPENDENCY_INVALID",
        dependency.sourceContract,
        `内部依赖目标缺少匹配的生效文件契约: ${dependency.targetSource}`
      ));
    }
  }

  return { contracts, fileContracts, legacyContracts, dependencies, issues };
}

function tableCell(value) {
  return String(value).replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function render(model) {
  const lines = [
    "# 代码契约总览",
    "",
    "> 生成文件：禁止手工修改",
    "> 裁决说明：本文件不参与裁决；发生冲突时，以对应的生效代码契约为准",
    `> Schema：${SCHEMA_VERSION}`,
    `> 来源摘要：${model.digest}`,
    "",
    "## 文件契约",
    "",
    "| 目标代码文件 | 文件契约 | 产品能力 | 适用范围 |",
    "| --- | --- | --- | --- |"
  ];
  if (!model.fileContracts.length) {
    lines.push("| 无 | 无 | 无 | 无 |");
  } else {
    for (const contract of model.fileContracts) {
      lines.push(
        `| \`${tableCell(contract.source)}\` | [\`${tableCell(contract.link)}\`](${contract.link}) | ${tableCell(contract.capability)} | ${tableCell(contract.scope)} |`
      );
    }
  }
  lines.push(
    "",
    "## Legacy 导航",
    "",
    "> Legacy 能力契约和协作契约仅用于迁移期导航，不满足目标代码文件一一映射。",
    "",
    "| 标识 | 类型 | 契约 | 适用范围 |",
    "| --- | --- | --- | --- |"
  );
  if (!model.legacyContracts.length) {
    lines.push("| 无 | 无 | 无 | 无 |");
  } else {
    for (const contract of model.legacyContracts) {
      lines.push(
        `| \`${tableCell(contract.id)}\` | ${tableCell(contract.type)} | [\`${tableCell(contract.link)}\`](${contract.link}) | ${tableCell(contract.scope)} |`
      );
    }
  }
  lines.push(
    "",
    "## 依赖",
    "",
    "| 发起文件 | 目标文件 | 类型 | 必需 | 交互点 |",
    "| --- | --- | --- | --- | --- |"
  );
  if (!model.dependencies.length) {
    lines.push("| 无 | 无 | 无 | 无 | 无 |");
  } else {
    for (const dependency of model.dependencies) {
      lines.push(
        `| \`${tableCell(dependency.source)}\` | \`${tableCell(dependency.targetSource)}\` | \`${dependency.type}\` | ${dependency.required ? "是" : "否"} | ${tableCell(dependency.interaction)} |`
      );
    }
  }
  lines.push("", "## 依赖图", "", "```mermaid", "flowchart LR");
  const nodeIds = new Map(model.fileContracts.map((contract, index) => [contract.source, `F${index + 1}`]));
  if (!model.fileContracts.length) lines.push("  EMPTY[\"无文件契约\"]");
  for (const contract of model.fileContracts) {
    lines.push(`  ${nodeIds.get(contract.source)}["${contract.source.replaceAll('"', "'")}"]`);
  }
  for (const dependency of model.dependencies) {
    lines.push(
      `  ${nodeIds.get(dependency.source)} -->|"${`${dependency.type}: ${dependency.interaction}`.replaceAll('"', "'")}"| ${nodeIds.get(dependency.targetSource)}`
    );
  }
  lines.push("```", "");
  return lines.join("\n");
}

async function overviewTarget(io, project) {
  const file = path.join(project, OVERVIEW_PATH);
  try {
    const info = await io.lstat(file);
    if (info.isSymbolicLink()) {
      const resolved = await io.realpath(file);
      if (!inside(project, resolved)) {
        throw new OverviewError("PATH_ESCAPE_BLOCKED", "契约总览符号链接越界", OVERVIEW_PATH);
      }
    }
  } catch (error) {
    if (error.code === "ENOENT") return file;
    throw error instanceof OverviewError
      ? error
      : new OverviewError("IO_FAILURE", `无法检查契约总览: ${error.message}`, OVERVIEW_PATH);
  }
  return file;
}

async function readOverview(io, project) {
  const file = await overviewTarget(io, project);
  try {
    return { exists: true, file, text: (await io.readFile(file)).toString("utf8") };
  } catch (error) {
    if (error.code === "ENOENT") return { exists: false, file, text: "" };
    throw error instanceof OverviewError
      ? error
      : new OverviewError("IO_FAILURE", `无法读取契约总览: ${error.message}`, OVERVIEW_PATH);
  }
}

async function atomicWrite(io, file, content) {
  const temporary = `${file}.${process.pid}.tmp`;
  const backup = `${file}.${process.pid}.bak`;
  await io.writeFile(temporary, content);
  try {
    try {
      await io.rename(temporary, file);
      return;
    } catch (error) {
      if (error.code !== "EEXIST" && error.code !== "EPERM") throw error;
    }
    await io.rename(file, backup);
    try {
      await io.rename(temporary, file);
    } catch (error) {
      await io.rename(backup, file).catch(() => {});
      throw error;
    }
    await io.rm(backup, { force: true });
  } catch (error) {
    await io.rm(temporary, { force: true }).catch(() => {});
    throw new OverviewError("IO_FAILURE", `无法写入契约总览: ${error.message}`, OVERVIEW_PATH);
  }
}

async function atomicRemove(io, file) {
  const backup = `${file}.${process.pid}.removing`;
  try {
    await io.rename(file, backup);
    try {
      await io.rm(backup, { force: true });
    } catch (error) {
      await io.rename(backup, file).catch(() => {});
      throw error;
    }
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw new OverviewError("IO_FAILURE", `无法删除契约总览: ${error.message}`, OVERVIEW_PATH);
  }
}

export async function run(operation, request = {}, options = {}) {
  if (operation !== "generate" && operation !== "check") {
    return argumentReport(operation, "", "未知命令");
  }
  const io = options.io ?? defaultIo;
  let project;
  try {
    project = await resolveProject(io, request.project);
  } catch (error) {
    return argumentReport(operation, request.project ? path.resolve(request.project) : "", error.message);
  }
  try {
    const analysis = await analyze(io, project);
    const base = { operation, project, contracts: analysis.contracts };
    if (analysis.issues.length) {
      return buildReport({ ...base, status: "rejected", issues: analysis.issues, outputPath: null });
    }
    const expected = analysis.contracts.length
      ? render({ ...analysis, digest: sourceDigest(analysis.contracts) })
      : null;
    const current = await readOverview(io, project);
    const outputPath = expected == null ? null : OVERVIEW_PATH;
    const matches = expected == null ? !current.exists : current.exists && current.text === expected;
    if (operation === "check") {
      return buildReport({
        ...base,
        status: matches ? "consistent" : "stale",
        issues: matches
          ? []
          : [issue(
            "OVERVIEW_STALE",
            OVERVIEW_PATH,
            expected == null ? "没有生效契约时不应存在总览" : "契约总览缺失或已过期"
          )],
        outputPath
      });
    }
    if (matches) return buildReport({ ...base, status: "consistent", issues: [], outputPath });
    if (expected == null) {
      await atomicRemove(io, current.file);
      return buildReport({ ...base, status: "removed", issues: [], outputPath: null });
    }
    await atomicWrite(io, current.file, expected);
    return buildReport({ ...base, status: "written", issues: [], outputPath });
  } catch (error) {
    const code = error instanceof OverviewError ? error.code : "IO_FAILURE";
    return buildReport({
      operation,
      project,
      contracts: [],
      status: "rejected",
      issues: [issue(code, error.path ?? "", error.message)],
      outputPath: null
    });
  }
}

export const generate = (request, options) => run("generate", request, options);
export const check = (request, options) => run("check", request, options);

export function defaultProject(moduleUrl = import.meta.url) {
  return path.resolve(path.dirname(fileURLToPath(moduleUrl)), "../../../../../");
}
