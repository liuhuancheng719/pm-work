import crypto from "node:crypto";
import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import {
  isValidGitUrl,
  removeGitKnowledgeRepo,
  syncGitKnowledgeBase,
} from "@/lib/local-knowledge";
import { withApiLogging } from "@/lib/logger";
import { readConfig, updateConfig } from "@/lib/storage";
import type { KnowledgeBaseItem, KnowledgeBaseType } from "@/types/workbench";

function deriveName(type: KnowledgeBaseType, location: string): string {
  const trimmed = location.trim().replace(/[\\/]+$/, "");
  if (type === "git") {
    const seg = trimmed.split(/[/:]/).filter(Boolean).pop() || "Git 知识库";
    return seg.replace(/\.git$/i, "") || "Git 知识库";
  }
  return path.basename(trimmed) || "本地知识库";
}

export const GET = withApiLogging("knowledge-bases", async () => {
  const config = await readConfig();
  return NextResponse.json({ knowledgeBases: config.knowledgeBases ?? [] });
});

export const POST = withApiLogging("knowledge-bases", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      type?: KnowledgeBaseType;
      location?: string;
      branch?: string;
    };

    const type: KnowledgeBaseType | null =
      body.type === "git" ? "git" : body.type === "local" ? "local" : null;
    if (!type) {
      return NextResponse.json({ error: "知识库类型无效" }, { status: 400 });
    }

    const rawLocation = typeof body.location === "string" ? body.location.trim() : "";
    if (!rawLocation) {
      return NextResponse.json(
        { error: type === "git" ? "请填写 Git 仓库地址" : "请选择本地知识库目录" },
        { status: 400 }
      );
    }

    let resolvedLocation = rawLocation;
    if (type === "local") {
      resolvedLocation = path.resolve(rawLocation);
      const stat = await fs.stat(resolvedLocation).catch(() => null);
      if (!stat?.isDirectory()) {
        return NextResponse.json(
          { error: "本地知识库目录不存在或不是有效的文件夹" },
          { status: 400 }
        );
      }
    } else if (!isValidGitUrl(rawLocation)) {
      return NextResponse.json(
        { error: "请使用不含内嵌凭据的 Git URL，或使用 git@主机:仓库路径" },
        { status: 400 }
      );
    }

    const id =
      typeof body.id === "string" && body.id.trim()
        ? body.id.trim().slice(0, 80)
        : `kb-${crypto.randomUUID().slice(0, 8)}`;
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : deriveName(type, resolvedLocation);
    const branch =
      type === "git" && typeof body.branch === "string"
        ? body.branch.trim().slice(0, 120)
        : "";

    const nextItem: KnowledgeBaseItem = {
      id,
      name,
      type,
      location: resolvedLocation,
      ...(branch ? { branch } : {}),
    };

    if (type === "git") {
      const { syncedAt } = await syncGitKnowledgeBase(nextItem);
      nextItem.lastSyncedAt = syncedAt;
      delete nextItem.syncError;
    }

    const updated = await updateConfig((current) => {
      const existing = current.knowledgeBases ?? [];
      const idx = existing.findIndex((kb) => kb.id === id);
      const nextList =
        idx >= 0
          ? existing.map((kb, i) => (i === idx ? nextItem : kb))
          : [...existing, nextItem];
      return {
        ...current,
        knowledgeBases: nextList,
      };
    });

    return NextResponse.json({
      item: nextItem,
      knowledgeBases: updated.knowledgeBases ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存知识库失败" },
      { status: 400 }
    );
  }
});

export const PATCH = withApiLogging("knowledge-bases", async (req: Request) => {
  try {
    const body = (await req.json()) as { id?: string };
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "缺少知识库 ID" }, { status: 400 });
    }

    const config = await readConfig();
    const target = (config.knowledgeBases ?? []).find((kb) => kb.id === id);
    if (!target) {
      return NextResponse.json({ error: "未找到指定的知识库" }, { status: 404 });
    }
    if (target.type !== "git") {
      return NextResponse.json({ error: "仅 Git 仓库知识库支持拉取同步" }, { status: 400 });
    }

    try {
      const { syncedAt } = await syncGitKnowledgeBase(target);
      const updated = await updateConfig((current) => ({
        ...current,
        knowledgeBases: (current.knowledgeBases ?? []).map((kb) =>
          kb.id === id ? { ...kb, lastSyncedAt: syncedAt, syncError: undefined } : kb
        ),
      }));
      return NextResponse.json({
        knowledgeBases: updated.knowledgeBases ?? [],
      });
    } catch (syncErr) {
      const errorMsg = syncErr instanceof Error ? syncErr.message : "Git 同步失败";
      await updateConfig((current) => ({
        ...current,
        knowledgeBases: (current.knowledgeBases ?? []).map((kb) =>
          kb.id === id ? { ...kb, syncError: errorMsg } : kb
        ),
      }));
      return NextResponse.json({ error: errorMsg }, { status: 500 });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "同步知识库失败" },
      { status: 400 }
    );
  }
});

export const DELETE = withApiLogging("knowledge-bases", async (req: Request) => {
  try {
    const url = new URL(req.url);
    let id = url.searchParams.get("id")?.trim() || "";
    if (!id) {
      const body = (await req.json().catch(() => ({}))) as { id?: string };
      id = typeof body.id === "string" ? body.id.trim() : "";
    }
    if (!id) {
      return NextResponse.json({ error: "缺少知识库 ID" }, { status: 400 });
    }

    const config = await readConfig();
    const target = (config.knowledgeBases ?? []).find((kb) => kb.id === id);
    if (target?.type === "git") {
      await removeGitKnowledgeRepo(id);
    }

    const updated = await updateConfig((current) => {
      const nextList = (current.knowledgeBases ?? []).filter((kb) => kb.id !== id);
      const nextLocalDir =
        nextList.find((kb) => kb.type === "local")?.location || "";
      return {
        ...current,
        knowledgeBases: nextList,
        localKnowledgeDir: nextLocalDir,
      };
    });

    return NextResponse.json({
      knowledgeBases: updated.knowledgeBases ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "删除知识库失败" },
      { status: 400 }
    );
  }
});
