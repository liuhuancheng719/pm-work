import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const usage = 'Usage: npm run release -- [patch|minor|major|<x.y.z>] [--notes "修复了..."] [--commit | --push]';

function release() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      notes: { type: "string", short: "m" },
      commit: { type: "boolean" },
      push: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }

  const [bump = "patch"] = positionals;
  const bumps = ["major", "minor", "patch"];
  const bumpIndex = bumps.indexOf(bump);
  if (positionals.length > 1 || (bumpIndex === -1 && !versionPattern.test(bump))) {
    throw new Error(usage);
  }

  process.chdir(fileURLToPath(new URL("../", import.meta.url)));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  if (typeof pkg.version !== "string" || !versionPattern.test(pkg.version)) {
    throw new Error("package.json must have an x.y.z version.");
  }
  const version = bumpIndex === -1 ? bump : pkg.version.split(".").map((part, index) => {
    if (index < bumpIndex) return part;
    return index === bumpIndex ? String(BigInt(part) + 1n) : "0";
  }).join(".");
  const tag = `v${version}`;

  const changelog = readFileSync("CHANGELOG.md", "utf8");
  const firstSection = changelog.search(/^## \[/m);
  if (firstSection === -1) throw new Error("CHANGELOG.md needs a version heading starting with '## ['.");

  const files = ["package.json"];
  const hasLock = existsSync("package-lock.json");
  const lock = hasLock ? JSON.parse(readFileSync("package-lock.json", "utf8")) : null;
  if (hasLock) {
    if (!lock || typeof lock !== "object" || Array.isArray(lock)
      || (lock.lockfileVersion >= 2 && !lock.packages?.[""])) {
      throw new Error("package-lock.json is missing valid root package metadata.");
    }
    files.push("package-lock.json");
  }
  files.push("CHANGELOG.md");

  if (values.commit || values.push) {
    const staged = execFileSync("git", ["diff", "--cached", "--name-only", "-z"], { encoding: "utf8" })
      .split("\0").filter(file => file && !files.includes(file));
    const conflicts = execFileSync("git", ["ls-files", "--unmerged"], { encoding: "utf8" });
    if (staged.length || conflicts) {
      throw new Error("Resolve Git conflicts and commit or unstage unrelated changes before releasing.");
    }
    if (values.push) {
      const branch = execFileSync("git", ["branch", "--show-current"], { encoding: "utf8" }).trim();
      if (branch !== "main") throw new Error("--push must be run from the main branch.");
      execFileSync("git", ["remote", "get-url", "--push", "origin"]);
    }
  }

  pkg.version = version;
  writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
  if (lock) {
    lock.version = version;
    if (lock.packages?.[""]) lock.packages[""].version = version;
    writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
  }
  if (!changelog.split(/\r?\n/).some(line => line.startsWith(`## [${tag}]`))) {
    const eol = changelog.includes("\r\n") ? "\r\n" : "\n";
    const notes = (values.notes ?? "").split(/\r?\n/)
      .map(line => line.trim().replace(/^[-*+]\s+/, "")).filter(Boolean);
    const bullets = (notes.length ? notes : ["日常问题修复与体验优化。"]).map(note => `- ${note}`);
    const date = new Date().toLocaleDateString("sv-SE");
    const section = [`## [${tag}] - ${date}`, "", ...bullets, "", ""].join(eol);
    writeFileSync("CHANGELOG.md", changelog.slice(0, firstSection) + section + changelog.slice(firstSection));
  }

  const message = `chore: release ${tag}`;
  if (values.commit || values.push) {
    execFileSync("git", ["add", "--", ...files], { stdio: "inherit" });
    const changes = execFileSync("git", ["diff", "--cached", "--name-only", "--", ...files]);
    if (changes.length) {
      execFileSync("git", ["commit", "-m", message, "--", ...files], { stdio: "inherit" });
    }
  } else {
    console.log(`Prepared ${tag}.`);
    console.log(`git add -- ${files.join(" ")}`);
    console.log(`git commit -m "${message}" -- ${files.join(" ")}`);
  }
  if (values.push) {
    execFileSync("git", ["push", "origin", "main"], { stdio: "inherit" });
  } else {
    console.log("git push origin main");
  }
}

try {
  release();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
