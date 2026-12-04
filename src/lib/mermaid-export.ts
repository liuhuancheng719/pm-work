"use client";

import mermaid from "mermaid";

export async function svgToPngBlob(svg: string): Promise<Blob> {
  const diagram = new DOMParser().parseFromString(svg, "image/svg+xml")
    .documentElement as unknown as SVGSVGElement;

  let width = diagram.viewBox?.baseVal?.width || 0;
  let height = diagram.viewBox?.baseVal?.height || 0;
  if (!width || !height) {
    width = parseFloat(diagram.getAttribute("width") || "0") || 1200;
    height = parseFloat(diagram.getAttribute("height") || "0") || 800;
  }

  const scale = Math.min(2, 4096 / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  diagram.setAttribute("width", String(canvas.width));
  diagram.setAttribute("height", String(canvas.height));
  diagram.style.removeProperty("max-width");

  const source = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(diagram)], {
      type: "image/svg+xml",
    })
  );
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    );
    if (!blob) throw new Error("PNG export failed");
    return blob;
  } finally {
    URL.revokeObjectURL(source);
  }
}

export async function renderMermaidToPngDataUrl(code: string): Promise<string | null> {
  if (!code.trim()) return null;
  try {
    mermaid.initialize({
      startOnLoad: false,
      theme: "default",
      securityLevel: "strict",
      // SVG text stays crisp and readable when rasterized onto Canvas
      htmlLabels: false,
    });
    const renderId = `mmd_word_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const { svg } = await mermaid.render(renderId, code);
    const blob = await svgToPngBlob(svg);
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("读取流程图 PNG 失败"));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
