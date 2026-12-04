import { NextResponse } from "next/server";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { withApiLogging } from "@/lib/logger";

export const GET = withApiLogging("fs/browse", async (req: Request) => {
  try {
    const { searchParams } = new URL(req.url);
    const rawPath = searchParams.get("path");
    const homeDir = os.homedir();
    const targetPath = rawPath ? path.resolve(rawPath) : homeDir;

    const stat = await fs.stat(targetPath);
    if (!stat.isDirectory()) {
      return NextResponse.json({ error: "目标不是文件夹" }, { status: 400 });
    }

    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    const dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => ({
        name: e.name,
        path: path.join(targetPath, e.name),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    let shortcuts = [
      { label: "主目录 (~)", path: homeDir },
      { label: "桌面 (Desktop)", path: path.join(homeDir, "Desktop") },
      { label: "文稿 (Documents)", path: path.join(homeDir, "Documents") },
      { label: "当前工作区", path: process.cwd() },
    ];

    if (process.platform === "win32") {
      const driveShortcuts = await Promise.all(
        Array.from("CDEFGHIJKLMNOPQRSTUVWXYZAB", async (letter) => {
          const drivePath = `${letter}:\\`;
          try {
            await fs.access(drivePath);
            return { label: `本地磁盘 (${letter}:)`, path: drivePath };
          } catch {
            return null;
          }
        })
      );
      shortcuts.push(...driveShortcuts.filter((shortcut) => shortcut !== null));

      const shortcutPaths = new Set<string>();
      shortcuts = shortcuts.filter((shortcut) => {
        const normalizedPath = path.win32.resolve(shortcut.path).toLowerCase();
        if (shortcutPaths.has(normalizedPath)) return false;
        shortcutPaths.add(normalizedPath);
        return true;
      });
    }

    const parentPath = path.dirname(targetPath);
    return NextResponse.json({
      currentPath: targetPath,
      parentPath: parentPath !== targetPath ? parentPath : null,
      shortcuts,
      dirs,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取目录失败" },
      { status: 400 }
    );
  }
});
